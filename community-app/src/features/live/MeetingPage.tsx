import { keepPreviousData, useQueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { endMeeting, getMeeting, joinMeeting, leaveMeeting, LIVE_IS_DEMO, meetingAccess, startMeeting, zoomJoin, type Meeting, type ZoomRoom } from '@/core/live';
import { loadZoomVideo } from '@/core/live/sdkLoaders';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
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
  const version = useSession((s) => s.storeVersion);
  const { data: meeting, isLoading } = useQuery({ queryKey: ['meeting', id, account.id, version], queryFn: () => getMeeting(viewer, id), enabled: Boolean(viewer.member), refetchInterval: 30_000, placeholderData: keepPreviousData });
  const { data: access } = useQuery({ queryKey: ['meeting-access', meeting?.space.id, account.id, version], queryFn: () => meetingAccess(viewer, meeting?.space.id), enabled: Boolean(meeting), placeholderData: keepPreviousData });

  if (!viewer.member) return <EmptyState page title="Meetings are for members" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>Sign in to join meetings in your Spaces.</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!meeting) return <EmptyState page title="This meeting isn’t available" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>It may be in a Space you can’t see, or it may not exist.</EmptyState>;

  const isHost = meeting.host?.id === viewer.member.id;
  const canRun = isHost || Boolean(access?.canHost);
  const canJoin = meeting.status === 'live' && Boolean(access?.meetingsOn) && (Boolean(access?.canJoinTier) || canRun);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <p className="label-caps inline-flex items-center gap-2 text-muted">
          {meeting.status === 'live' ? <><LiveDot /><span className="text-[#ff8a8d]">Meeting on now</span></> : meeting.status === 'ended' ? 'Ended' : 'Meeting'}
          {meeting.privateFor?.length ? <span>· Private call</span> : <span>· <Link to={`/spaces/${meeting.space.slug}`} className="hover:text-tungsten">{meeting.space.name}</Link></span>}
          {LIVE_IS_DEMO && <MockBadge>Preview: no one is on video</MockBadge>}
        </p>
        <h1 className="font-display text-4xl leading-tight">{meeting.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {meeting.host && <Avatar member={meeting.host} size="sm" to={memberHref(meeting.host)} />}
          <span>{meeting.host ? <><Link to={`/members/${meeting.host.handle}`} className="font-medium hover:text-tungsten">{meeting.host.displayName}</Link>{showsAiTag(meeting.host) && <AiBadge />}</> : 'A host'} <span className="text-muted">· {meetingWhen(meeting)}</span></span>
          {meeting.status === 'live' && access && <span className="text-muted">· {meeting.inCall} of {access.participantCap} in the meeting</span>}
        </div>
        {meeting.description && <p className="max-w-2xl text-text/85">{meeting.description}</p>}
      </header>
      {meeting.status === 'ended' && <Notice>This meeting has ended.</Notice>}
      {meeting.status === 'scheduled' && <Scheduled meeting={meeting} canRun={canRun} />}
      {meeting.status === 'live' && (canJoin
        ? access?.provider === 'cloudflare_realtime' && !LIVE_IS_DEMO ? <RealtimeMeetingRoom meeting={meeting} canRun={canRun} /> : <Room meeting={meeting} canRun={canRun} />
        : <Card className="flex flex-col items-start gap-3 p-6">
            <h2 className="font-display text-2xl">Meetings are part of Emerging Storyteller and up</h2>
            <p className="text-sm text-muted">Upgrade your membership to join meetings on video.</p>
            <ButtonLink to="/settings#membership">See memberships</ButtonLink>
          </Card>)}
    </div>
  );
}

function Scheduled({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const start = useAdminMutation(() => startMeeting(viewer, meeting.id));
  return (
    <Card className="flex flex-col items-start gap-3 p-6">
      <h2 className="font-display text-2xl">Starts {meetingWhen(meeting)}</h2>
      <p className="text-sm text-muted">{canRun ? 'Start it when you’re ready. Members who can see this Space can then join on video.' : 'Come back when it starts. You’ll join on video, here in the page.'}</p>
      {canRun && <Button type="button" onClick={() => start.run(undefined)} disabled={start.pending}>Start meeting</Button>}
      <Errors errors={start.errors} />
    </Card>
  );
}

type RoomState = { phase: 'out' } | { phase: 'joining' } | { phase: 'in'; demo: boolean } | { phase: 'left'; note: string };

function Room({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const tiles = useRef<HTMLDivElement>(null);
  const room = useRef<ZoomRoom | null>(null);
  const [state, setState] = useState<RoomState>({ phase: 'out' });
  const [camera, setCamera] = useState(false);
  const [people, setPeople] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const end = useAdminMutation(async () => { await room.current?.end(); room.current = null; return endMeeting(viewer, meeting.id); }, () => setState({ phase: 'left', note: 'You ended the meeting for everyone.' }));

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
      if (!loadZoomVideo || !tiles.current) throw new Error('The video player isn’t loaded here.');
      room.current = await zoomJoin({ pass: r.credentials, userName: viewer.member?.displayName ?? 'Member', host: tiles.current, publish: true, onPeople: setPeople }, await loadZoomVideo());
      setState({ phase: 'in', demo: false });
      setPeople(room.current.people());
    } catch (e) {
      await leaveMeeting(viewer, meeting.id);
      setError(e instanceof Error ? e.message : 'The meeting can’t be joined right now.');
      setState({ phase: 'out' });
    }
  }

  async function toggleCamera() {
    setError(null);
    try { await room.current?.setCamera(!camera); setCamera(!camera); }
    catch (e) { setError(e instanceof Error && e.name === 'NotAllowedError' ? 'Allow the camera and microphone to be seen and heard.' : 'The camera couldn’t start.'); }
  }

  async function leave() {
    await room.current?.stop();
    room.current = null;
    setCamera(false);
    await leaveMeeting(viewer, meeting.id);
    void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    setState({ phase: 'left', note: 'You left the meeting.' });
  }

  const inRoom = state.phase === 'in' && !state.demo;
  return (
    <section aria-label="Meeting video" className="flex flex-col gap-3">
      <div ref={tiles} className={inRoom ? 'min-h-64 w-full bg-black p-2' : 'hidden'} />
      {!inRoom && (
        <Card className="grid aspect-video place-items-center bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
          <span className="flex flex-col items-center gap-3">
            <Icon name="film" className="size-8 text-muted" />
            <span className="font-display text-xl">{state.phase === 'in' ? 'You’re in' : state.phase === 'left' ? 'Meeting' : 'Join on video'}</span>
            <span className="max-w-sm text-sm text-muted" role="status">
              {state.phase === 'in' ? 'Preview only: no camera is opened and no one is on video.'
                : state.phase === 'left' ? state.note
                : state.phase === 'joining' ? 'Joining…'
                : 'Your camera and microphone stay off until you turn them on. Only people who can see this Space can join.'}
            </span>
            {(state.phase === 'out' || state.phase === 'joining' || state.phase === 'left') && <Button type="button" onClick={() => void join()} disabled={state.phase === 'joining'}>{state.phase === 'left' ? 'Join again' : 'Join meeting'}</Button>}
          </span>
        </Card>
      )}
      {state.phase === 'in' && (
        <div className="flex flex-wrap items-center gap-3">
          {!state.demo && <Button type="button" variant="secondary" onClick={() => void toggleCamera()}>{camera ? 'Turn camera off' : 'Turn camera on'}</Button>}
          <Button type="button" variant="secondary" onClick={() => void leave()}>Leave</Button>
          {canRun && <Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>End for everyone</Button>}
          {!state.demo && <span className="text-sm text-muted" role="status">{people} in the meeting</span>}
        </div>
      )}
      {canRun && state.phase !== 'in' && <div><Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>End meeting</Button></div>}
      {error && <Errors errors={[error]} />}
      <Errors errors={end.errors} />
    </section>
  );
}
