import { keepPreviousData, useQueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { endMeeting, getMeeting, joinMeeting, leaveMeeting, LIVE_IS_DEMO, meetingAccess, startMeeting, zoomJoin, type Meeting, type ZoomRoom } from '@/core/live';
import { loadZoomVideo } from '@/core/live/sdkLoaders';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { t as tr, useT } from '@/core/i18n';
import { AiBadge, showsAiTag, Button, ButtonLink, Card, EmptyState, Icon, MockBadge, Notice, Skeleton, Avatar, memberHref } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { LiveDot } from './LiveParts';
import { RealtimeMeetingRoom } from './RealtimeMeetingRoom';
import { meetingWhen } from './SpaceMeetings';

/** Keep this member's seat while they're in (the cap counts seats seen in the last 35 minutes). */
const RENEW_MS = 20 * 60_000;

/** A meeting's page: group video inside the page on Zoom's Video SDK (Joey, 2026-11-14). */
export function MeetingPage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('live');
  const version = useSession((s) => s.storeVersion);
  const { data: meeting, isLoading } = useQuery({ queryKey: ['meeting', id, account.id, version], queryFn: () => getMeeting(viewer, id), enabled: Boolean(viewer.member), refetchInterval: 30_000, placeholderData: keepPreviousData });
  const { data: access } = useQuery({ queryKey: ['meeting-access', meeting?.space.id, account.id, version], queryFn: () => meetingAccess(viewer, meeting?.space.id), enabled: Boolean(meeting), placeholderData: keepPreviousData });

  if (!viewer.member) return <EmptyState page title={t('MeetingPage.membersOnly')} action={<ButtonLink to="/join">{t('LivePage.join')}</ButtonLink>}>{t('MeetingPage.signIn')}</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!meeting) return <EmptyState page title={t('MeetingPage.unavailable')} action={<ButtonLink to="/spaces" variant="secondary">{t('LivePage.browseSpaces')}</ButtonLink>}>{t('LivePage.unavailableHelp')}</EmptyState>;

  const isHost = meeting.host?.id === viewer.member.id;
  const canRun = isHost || Boolean(access?.canHost);
  const canJoin = meeting.status === 'live' && Boolean(access?.meetingsOn) && (Boolean(access?.canJoinTier) || canRun);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <p className="label-caps inline-flex flex-wrap items-center gap-2 text-muted">
          {meeting.status === 'live' ? <><LiveDot /><span className="text-live-text">{t('MeetingPage.onNow')}</span></> : meeting.status === 'ended' ? t('LivePage.ended') : t('MeetingPage.meeting')}
          {meeting.privateFor?.length ? <span>· {t('MeetingPage.private')}</span> : <span>· <Link to={`/spaces/${meeting.space.slug}`} className="hover:text-tungsten">{meeting.space.name}</Link></span>}
          {LIVE_IS_DEMO && <MockBadge>{t('MeetingPage.demo')}</MockBadge>}
        </p>
        <h1 className="font-display text-4xl leading-tight">{meeting.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {meeting.host && <Avatar member={meeting.host} size="sm" to={memberHref(meeting.host)} />}
          <span>{meeting.host ? <><Link to={`/members/${meeting.host.handle}`} className="font-medium hover:text-tungsten">{meeting.host.displayName}</Link>{showsAiTag(meeting.host) && <AiBadge />}</> : t('LivePage.aHost')} <span className="text-muted">· {meetingWhen(meeting)}</span></span>
          {meeting.status === 'live' && access && <span className="text-muted">· {t('SpaceMeetings.inMeeting', { n: meeting.inCall, cap: access.participantCap })}</span>}
        </div>
        {meeting.description && <p className="max-w-2xl text-text/85">{meeting.description}</p>}
      </header>
      {meeting.status === 'ended' && <Notice>{t('MeetingPage.ended')}</Notice>}
      {meeting.status === 'scheduled' && <Scheduled meeting={meeting} canRun={canRun} />}
      {meeting.status === 'live' && (canJoin
        ? access?.provider === 'cloudflare_realtime' && !LIVE_IS_DEMO ? <RealtimeMeetingRoom meeting={meeting} canRun={canRun} /> : <Room meeting={meeting} canRun={canRun} />
        : <Card className="flex flex-col items-start gap-3 p-6">
            <h2 className="font-display text-2xl">{t('MeetingPage.tierTitle')}</h2>
            <p className="text-sm text-muted">{t('MeetingPage.tierHelp')}</p>
            <ButtonLink to="/settings#membership">{t('Stage.seeMemberships')}</ButtonLink>
          </Card>)}
    </div>
  );
}

function Scheduled({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('live');
  const start = useAdminMutation(() => startMeeting(viewer, meeting.id));
  return (
    <Card className="flex flex-col items-start gap-3 p-6">
      <h2 className="font-display text-2xl">{t('Scheduled.starts', { when: meetingWhen(meeting) })}</h2>
      <p className="text-sm text-muted">{canRun ? t('Scheduled.hostHelp') : t('Scheduled.memberHelp')}</p>
      {canRun && <Button type="button" onClick={() => start.run(undefined)} disabled={start.pending}>{t('Scheduled.start')}</Button>}
      <Errors errors={start.errors} />
    </Card>
  );
}

type RoomState = { phase: 'out' } | { phase: 'joining' } | { phase: 'in'; demo: boolean } | { phase: 'left'; note: string };

function Room({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { t } = useT('live');
  const tiles = useRef<HTMLDivElement>(null);
  const room = useRef<ZoomRoom | null>(null);
  const [state, setState] = useState<RoomState>({ phase: 'out' });
  const [camera, setCamera] = useState(false);
  const [people, setPeople] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const end = useAdminMutation(async () => { await room.current?.end(); room.current = null; return endMeeting(viewer, meeting.id); }, () => setState({ phase: 'left', note: tr('live:Room.endedForAll') }));

  // Leave Zoom when the page closes; renew the seat while in.
  useEffect(() => () => { void room.current?.stop(); }, []);
  useEffect(() => {
    if (state.phase !== 'in') return;
    const t = setInterval(() => { void joinMeeting(viewer, meeting.id); }, RENEW_MS);
    return () => clearInterval(t);
  }, [state.phase, viewer, meeting.id]);

  async function join() {
    setError(null);
    setState({ phase: 'joining' });
    const r = await joinMeeting(viewer, meeting.id);
    if (!r.ok) { setError(r.error); setState({ phase: 'out' }); return; }
    void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    if (!r.credentials) { setState({ phase: 'in', demo: true }); return; }
    try {
      if (!loadZoomVideo || !tiles.current) throw new Error(tr('live:Room.notLoaded'));
      room.current = await zoomJoin({ pass: r.credentials, userName: viewer.member?.displayName ?? tr('common:member'), host: tiles.current, publish: true, onPeople: setPeople }, await loadZoomVideo());
      setState({ phase: 'in', demo: false });
      setPeople(room.current.people());
    } catch (e) {
      await leaveMeeting(viewer, meeting.id);
      setError(e instanceof Error ? e.message : tr('live:Room.cantJoin'));
      setState({ phase: 'out' });
    }
  }

  async function toggleCamera() {
    setError(null);
    try { await room.current?.setCamera(!camera); setCamera(!camera); }
    catch (e) { setError(e instanceof Error && e.name === 'NotAllowedError' ? tr('live:Room.allowCamera') : tr('live:CameraStage.cameraFailed')); }
  }

  async function leave() {
    await room.current?.stop();
    room.current = null;
    setCamera(false);
    await leaveMeeting(viewer, meeting.id);
    void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    setState({ phase: 'left', note: tr('live:Room.left') });
  }

  const inRoom = state.phase === 'in' && !state.demo;
  return (
    <section aria-label={t('Room.label')} className="flex flex-col gap-3">
      <div ref={tiles} className={inRoom ? 'min-h-64 w-full bg-black p-2' : 'hidden'} />
      {!inRoom && (
        <Card className="grid aspect-video place-items-center bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
          <span className="flex flex-col items-center gap-3">
            <Icon name="film" className="size-8 text-muted" />
            <span className="font-display text-xl">{state.phase === 'in' ? t('Room.youreIn') : state.phase === 'left' ? t('MeetingPage.meeting') : t('Room.joinOnVideo')}</span>
            <span className="max-w-sm text-sm text-muted" role="status">
              {state.phase === 'in' ? t('Room.previewOnly')
                : state.phase === 'left' ? state.note
                : state.phase === 'joining' ? t('Room.joining')
                : t('Room.offUntil')}
            </span>
            {(state.phase === 'out' || state.phase === 'joining' || state.phase === 'left') && <Button type="button" onClick={() => void join()} disabled={state.phase === 'joining'}>{state.phase === 'left' ? t('Room.joinAgain') : t('Room.join')}</Button>}
          </span>
        </Card>
      )}
      {state.phase === 'in' && (
        <div className="flex flex-wrap items-center gap-3">
          {!state.demo && <Button type="button" variant="secondary" onClick={() => void toggleCamera()}>{camera ? t('Room.cameraOff') : t('Room.cameraOn')}</Button>}
          <Button type="button" variant="secondary" onClick={() => void leave()}>{t('Room.leave')}</Button>
          {canRun && <Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.endForAll')}</Button>}
          {!state.demo && <span className="text-sm text-muted" role="status">{t('Room.people', { count: people })}</span>}
        </div>
      )}
      {canRun && state.phase !== 'in' && <div><Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.end')}</Button></div>}
      {error && <Errors errors={[error]} />}
      <Errors errors={end.errors} />
    </section>
  );
}
