import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  cameraAdapter, endSession, getSession, hlsPlay, LIVE_IS_DEMO, LIVE_LIMITS, liveAccess, liveHeartbeat, listLiveMessages, moderateLiveMessage, postLiveMessage, zoomMeetingEmbed,
  type LiveMessage, type LiveSession,
} from '@/core/live';
import { loadHls, loadZoomMeeting } from '@/core/live/sdkLoaders';
import { useSessionStillLive } from '@/core/live/status';
import { liveEmbedFromUrl } from '@/core/richtext';
import { timeAgo } from '@/core/format';
import { fmtDateTime, t as tr, Trans, useT } from '@/core/i18n';
import { canModerate } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, showsAiTag, Button, ButtonLink, Card, EmptyState, MockBadge, Notice, Skeleton, panelId, tabId, Avatar, memberHref } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { MediaEmbed } from '@/features/richtext/MediaEmbed';
import { CameraStage } from './CameraStage';
import { LabelledTabList } from './LabelledTabList';
import { LiveDot, sessionWhen } from './LiveParts';

/** How often a host's open page tells the server the session is still going. Camera sessions end after 90 seconds without it. */
export const LIVE_HEARTBEAT_MS = 30_000;

/** A Live session's watch page: the player (or "Join live"), a chat and a questions box (plan 2l, item 11). */
export function LivePage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('live');
  const version = useSession((s) => s.storeVersion);
  const queryClient = useQueryClient();
  // The realtime feed says the moment a session ends; the page switches over at once, then reloads for the replay.
  const stillLive = useSessionStillLive(id);
  const { data: fetched, isLoading } = useQuery({ queryKey: ['live-session', id, account.id, version], queryFn: () => getSession(viewer, id), enabled: Boolean(viewer.member), refetchInterval: 30_000, placeholderData: keepPreviousData });
  const [ending, setEnding] = useState(false);
  const session = fetched && fetched.status === 'live' && !stillLive ? { ...fetched, status: 'ended' as const, endedAt: fetched.endedAt ?? new Date().toISOString() } : fetched;
  const { data: access } = useQuery({ queryKey: ['live-access', session?.space.id, account.id, version], queryFn: () => liveAccess(viewer, session?.space.id), enabled: Boolean(session), placeholderData: keepPreviousData });
  useEffect(() => { if (!stillLive) void queryClient.invalidateQueries({ queryKey: ['live-session', id] }); }, [stillLive, id, queryClient]);
  const hosting = Boolean(session && viewer.member && session.status === 'live' && session.host?.id === viewer.member.id);
  useEffect(() => {
    if (!hosting) return;
    const beat = () => { void liveHeartbeat(viewer, id); };
    beat();
    const timer = setInterval(beat, LIVE_HEARTBEAT_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one heartbeat loop per hosted session
  }, [hosting, id]);

  if (!viewer.member) {
    return <EmptyState page title={t('LivePage.membersOnly')} action={<ButtonLink to="/join">{t('LivePage.join')}</ButtonLink>}>{t('LivePage.signIn')}</EmptyState>;
  }
  if (isLoading) return <Skeleton className="h-96" />;
  if (!session) return <EmptyState page title={t('LivePage.unavailable')} action={<ButtonLink to="/spaces" variant="secondary">{t('LivePage.browseSpaces')}</ButtonLink>}>{t('LivePage.unavailableHelp')}</EmptyState>;

  const isHost = session.host?.id === viewer.member.id;
  const canEnd = session.status === 'live' && (isHost || canModerate(viewer) || Boolean(access?.goLive));
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <p className="label-caps inline-flex flex-wrap items-center gap-2 text-muted">
          {session.status === 'live' ? <><LiveDot /><span className="text-live-text">{t('LivePage.liveNow')}</span></> : t('LivePage.ended')}
          <span>· <Link to={`/spaces/${session.space.slug}`} className="hover:text-tungsten">{session.space.name}</Link></span>
          {LIVE_IS_DEMO && <MockBadge>{t('LivePage.demo')}</MockBadge>}
        </p>
        <h1 className="font-display text-4xl leading-tight">{session.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {session.host && <Avatar member={session.host} size="sm" to={memberHref(session.host)} />}
          <span>{session.host ? <><Link to={`/members/${session.host.handle}`} className="font-medium hover:text-tungsten">{session.host.displayName}</Link>{showsAiTag(session.host) && <AiBadge />}</> : t('LivePage.aHost')} <span className="text-muted">· {sessionWhen(session)}</span></span>
          {canEnd && <Button type="button" variant="secondary" className="ms-auto px-3 py-2 text-xs" onClick={() => setEnding(true)}>{t('LivePage.end')}</Button>}
        </div>
        {session.description && <p className="max-w-2xl text-text/85">{session.description}</p>}
      </header>
      {session.status === 'ended' && (
        <Notice>
          {t('LivePage.endedNotice')}{' '}
          {session.resourceId
            ? <Trans t={t} i18nKey={session.replayUrl ? 'LivePage.savedWithReplay' : 'LivePage.saved'} components={{ a: <Link to="/resources" className="underline underline-offset-2 hover:text-tungsten" /> }} />
            : t('LivePage.keptHere')}
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Stage session={session} isHost={isHost} />
        {session.url !== null || session.kind === 'camera' && access?.watch ? <Conversation session={session} canModerateHere={isHost || canModerate(viewer) || Boolean(access?.goLive)} /> : null}
      </div>
      {ending && <EndDialog session={session} onClose={() => setEnding(false)} />}
    </div>
  );
}

function Stage({ session, isHost }: { session: LiveSession; isHost: boolean }) {
  const { t } = useT('live');
  if (session.kind !== 'camera' && session.url === null) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <h2 className="font-display text-2xl">{t('Stage.tierTitle')}</h2>
        <p className="text-sm text-muted">{t('Stage.tierHelp')}</p>
        <ButtonLink to="/settings#membership">{t('Stage.seeMemberships')}</ButtonLink>
      </Card>
    );
  }
  if (session.kind === 'camera') return <CameraStage session={session} isHost={isHost} />;
  const url = session.status === 'live' ? session.url : session.replayUrl;
  if (!url) return <Card className="p-6 text-sm text-muted">{session.status === 'ended' ? t('Stage.noReplay') : t('LivePage.endedNotice')}</Card>;
  if (session.provider === 'hls' || session.provider === 'video') return <LinkVideo url={url} hls={session.provider === 'hls'} title={session.title} />;
  const info = liveEmbedFromUrl(url);
  // A replay plays here in the platform's own player (YouTube's privacy-enhanced one), with a link out if it won't load
  // (Joey, 2026-11-16: "allow the video on those platforms to be embedded").
  // Twitch replays aren't embedded (Joey, 2026-11-16: "don't include Twitch"): a Twitch link points at the channel,
  // not the recording, so the page links out and keeps the chat and questions.
  if (session.status === 'ended' && info?.provider === 'twitch') {
    return (
      <section aria-label={t('Stage.replay')}><Card className="flex flex-col items-start gap-3 p-6">
        <h2 className="font-display text-2xl">{t('Stage.twitchTitle')}</h2>
        <p className="text-sm text-muted">{t('Stage.twitchHelp')}</p>
        <a href={info.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-tungsten px-5 py-3 text-sm font-semibold text-ink hover:brightness-110">{t('Stage.watchOnTwitch')}<span className="sr-only"> {t('Stage.newTab')}</span></a>
      </Card></section>
    );
  }
  if (info && info.player !== 'join') {
    return session.status === 'ended'
      ? <section aria-label={t('Stage.replay')}><MediaEmbed info={info} className="my-0" linkVerb="Watch" /></section>
      : <MediaEmbed info={info} className="my-0" />;
  }
  const site = info?.site ?? hostOf(url);
  return (
    <Card className="flex flex-col items-start gap-3 p-6">
      <h2 className="font-display text-2xl">{t('Stage.onSite', { site })}</h2>
      <p className="text-sm text-muted">{joinReason(session.provider, site)}</p>
      <p className="text-sm text-muted">{t('Stage.dontShare')}</p>
      {session.status === 'live'
        ? <a href={info?.href ?? url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-tungsten px-5 py-3 text-sm font-semibold text-ink hover:brightness-110">{t('Stage.joinLive')}<span className="sr-only"> {t('Stage.joinLiveSr', { site })}</span></a>
        : <p className="text-sm">{t('Stage.meetingEnded')}</p>}
      {session.status === 'live' && session.provider === 'zoom' && loadZoomMeeting && <ZoomMeetingInPage session={session} />}
    </Card>
  );
}

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return tr('live:Stage.anotherSite'); } };

/** Why a link opens in a new tab instead of playing here. */
function joinReason(provider: string | null, site: string): string {
  if (provider === 'zoom') return tr('live:Stage.zoomReason');
  if (provider === 'other') return tr('live:Stage.otherReason', { site });
  return tr('live:Stage.noFrameReason', { site });
}

/** An HLS stream (.m3u8) or a video file, from an "Other" link: plays here, in the browser's own player. */
function LinkVideo({ url, hls, title }: { url: string; hls: boolean; title: string }) {
  const { t } = useT('live');
  const video = useRef<HTMLVideoElement>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!hls || !video.current) return;
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    hlsPlay(video.current, url, loadHls).then((p) => { if (alive) stop = p.stop; else void p.stop(); }, (e: unknown) => { if (alive) setNote(e instanceof Error ? e.message : tr('live:LinkVideo.cantPlay')); });
    return () => { alive = false; void stop?.(); };
  }, [hls, url]);
  return (
    <div className="flex flex-col gap-2">
      <video ref={video} className="aspect-video w-full bg-black" controls playsInline autoPlay={hls} src={hls ? undefined : url} aria-label={t('LinkVideo.label', { title })} />
      {note && <Notice>{note}</Notice>}
    </div>
  );
}

/** Zoom's meeting player in the page, attendee only. Only shown once its SDK can load (it can't yet: see sdkLoaders.ts). */
function ZoomMeetingInPage({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const { viewer } = useViewer();
  const { t } = useT('live');
  const root = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !loadZoomMeeting) return;
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    const load = loadZoomMeeting;
    void adapter.join(session.id).then(async (r) => {
      if (!alive) return;
      if (!r.ok || r.credentials?.kind !== 'zoom-meeting' || !root.current) { setNote(r.ok ? tr('live:ZoomMeetingInPage.cantShow') : r.error); return; }
      try { const p = await zoomMeetingEmbed(r.credentials, root.current, viewer.member?.displayName ?? tr('common:member'), await load()); if (alive) stop = p.stop; else void p.stop(); }
      catch (e) { if (alive) setNote(e instanceof Error ? e.message : tr('live:ZoomMeetingInPage.cantShow')); }
    });
    return () => { alive = false; void stop?.(); };
  }, [on, adapter, session.id, viewer.member?.displayName]);
  return (
    <div className="w-full">
      {!on && <Button type="button" variant="secondary" onClick={() => setOn(true)}>{t('ZoomMeetingInPage.watchHere')}</Button>}
      <div ref={root} className={on ? 'mt-3 min-h-80 w-full' : 'hidden'} />
      {note && <Notice>{note}</Notice>}
    </div>
  );
}

function Conversation({ session, canModerateHere }: { session: LiveSession; canModerateHere: boolean }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { t } = useT('live');
  const [tab, setTab] = useState<'Chat' | 'Questions'>('Chat');
  const { data: messages = [] } = useQuery({ queryKey: ['live-messages', session.id, account.id, version], queryFn: () => listLiveMessages(viewer, session.id), refetchInterval: 5_000, placeholderData: keepPreviousData });
  const shown = messages.filter((m) => m.kind === (tab === 'Chat' ? 'chat' : 'question'));
  return (
    <Card as="section" className="flex max-h-[36rem] flex-col">
      <LabelledTabList tabs={['Chat', 'Questions'] as const} current={tab} onChange={setTab} label={t('Conversation.label')} labelOf={(x) => t(`Conversation.tabs.${x}`)} />
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="flex min-h-0 flex-1 flex-col">
        <ol aria-label={tab === 'Chat' ? t('Conversation.chatMessages') : t('Conversation.tabs.Questions')} className="flex-1 space-y-3 overflow-y-auto p-4">
          {shown.length === 0 && <li className="text-sm text-muted">{tab === 'Chat' ? t('Conversation.noMessages') : t('Conversation.noQuestions')}</li>}
          {shown.map((m) => <MessageItem key={m.id} m={m} canModerateHere={canModerateHere} ended={session.status === 'ended'} />)}
        </ol>
        {session.status === 'live' ? <Composer sessionId={session.id} kind={tab === 'Chat' ? 'chat' : 'question'} /> : <p className="border-t border-line p-3 text-xs text-muted">{t('Conversation.ended')}</p>}
      </div>
    </Card>
  );
}

function MessageItem({ m, canModerateHere, ended = false }: { m: LiveMessage; canModerateHere: boolean; ended?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('live');
  const act = useAdminMutation((action: 'answered' | 'unanswered' | 'hide' | 'show') => moderateLiveMessage(viewer, m.id, action));
  return (
    <li className={clsx('text-sm', m.hidden && 'opacity-60')}>
      <p>
        <span className="font-medium">{m.author?.displayName ?? t('MessageItem.deleted')}</span>{showsAiTag(m.author) && <AiBadge />}
        {/* After the session, each message keeps the time it was sent. */}
        <time dateTime={m.createdAt} className="ms-2 text-xs text-muted">{ended ? fmtDateTime(m.createdAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : timeAgo(m.createdAt)}</time>
        {m.kind === 'question' && m.answered && <span className="ms-2 text-xs text-tungsten">{t('MessageItem.answered')}</span>}
        {m.hidden && <span className="ms-2 text-xs text-muted">{t('MessageItem.hidden')}</span>}
      </p>
      <p className="whitespace-pre-wrap text-text/90">{m.body}</p>
      {canModerateHere && (
        <p className="mt-1 flex flex-wrap gap-3 text-xs text-muted">
          {m.kind === 'question' && <button type="button" className="hover:text-tungsten" onClick={() => act.run(m.answered ? 'unanswered' : 'answered')}>{m.answered ? t('MessageItem.markUnanswered') : t('MessageItem.markAnswered')}</button>}
          <button type="button" className="hover:text-tungsten" onClick={() => act.run(m.hidden ? 'show' : 'hide')}>{m.hidden ? t('MessageItem.restore') : t('MessageItem.hide')}<span className="sr-only"> {t('MessageItem.from', { name: m.author?.displayName ?? t('MessageItem.aMember') })}</span></button>
        </p>
      )}
    </li>
  );
}

function Composer({ sessionId, kind }: { sessionId: string; kind: LiveMessage['kind'] }) {
  const { viewer } = useViewer();
  const { t } = useT('live');
  const id = useId();
  const [body, setBody] = useState('');
  // The text goes with the click itself, so what's sent is what the box shows at that moment.
  const send = useAdminMutation((text: string) => postLiveMessage(viewer, sessionId, kind, text), () => setBody(''));
  const label = kind === 'chat' ? t('Composer.chatLabel') : t('Composer.questionLabel');
  return (
    <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.run(body); }}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex gap-2">
        <input id={id} className={inputClass} value={body} maxLength={LIVE_LIMITS.message} onChange={(e) => setBody(e.target.value)} placeholder={kind === 'chat' ? t('Composer.chatPlaceholder') : t('Composer.questionPlaceholder')} />
        <Button type="submit" disabled={send.pending || !body.trim()} className="px-4 py-2 text-xs">{kind === 'chat' ? t('common:send') : t('Composer.ask')}</Button>
      </div>
      <Errors errors={send.errors} />
    </form>
  );
}

function EndDialog({ session, onClose }: { session: LiveSession; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('live');
  const id = useId();
  const [replay, setReplay] = useState('');
  const [done, setDone] = useState<string | null | undefined>(undefined);
  const end = useAdminMutation(() => endSession(viewer, session.id, replay), (res) => setDone(res));
  const keepsRecording = session.kind === 'embed' && ['youtube', 'vimeo', 'facebook', 'twitch'].includes(session.provider ?? '');
  return (
    <AdminDialog title={t('EndDialog.title')} description={t('EndDialog.description')} onClose={onClose}>
      {done !== undefined ? (
        <div className="mt-5 flex flex-col gap-4">
          <Notice tone="success">{done ? t('EndDialog.doneReplay') : t('EndDialog.doneNoReplay')}</Notice>
          <div className="flex justify-end"><Button type="button" onClick={onClose}>{t('common:close')}</Button></div>
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); end.run(undefined); }}>
          {session.kind === 'camera' ? <p className="text-sm text-muted">{t('EndDialog.cameraFirst')}</p> : <label htmlFor={id} className={labelClass}>
            {t('EndDialog.replayLink')}
            <input id={id} className={inputClass} value={replay} onChange={(e) => setReplay(e.target.value)} placeholder={/* i18n-ignore */ 'https://www.youtube.com/watch?v=…'} inputMode="url" />
            <span className="font-normal normal-case tracking-normal">{keepsRecording ? t('EndDialog.keepsRecording') : t('EndDialog.pasteRecording')}</span>
          </label>}
          <Errors errors={end.errors} />
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>{t('EndDialog.keepGoing')}</Button>
            <Button type="submit" disabled={end.pending}>{t('LivePage.end')}</Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
