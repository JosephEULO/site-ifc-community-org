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
import { canModerate } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, showsAiTag, Button, ButtonLink, Card, EmptyState, MockBadge, Notice, Skeleton, TabList, panelId, tabId, Avatar, memberHref } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { MediaEmbed } from '@/features/richtext/MediaEmbed';
import { CameraStage } from './CameraStage';
import { LiveDot, sessionWhen } from './LiveParts';

/** How often a host's open page tells the server the session is still going. Camera sessions end after 90 seconds without it. */
export const LIVE_HEARTBEAT_MS = 30_000;

/** A Live session's watch page: the player (or "Join live"), a chat and a questions box (plan 2l, item 11). */
export function LivePage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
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
    return <EmptyState page title="Live is for members" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>Sign in to watch live sessions in your Spaces.</EmptyState>;
  }
  if (isLoading) return <Skeleton className="h-96" />;
  if (!session) return <EmptyState page title="This session isn’t available" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>It may be in a Space you can’t see, or it may not exist.</EmptyState>;

  const isHost = session.host?.id === viewer.member.id;
  const canEnd = session.status === 'live' && (isHost || canModerate(viewer) || Boolean(access?.goLive));
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <p className="label-caps inline-flex items-center gap-2 text-muted">
          {session.status === 'live' ? <><LiveDot /><span className="text-[#ff8a8d]">Live now</span></> : 'Ended'}
          <span>· <Link to={`/spaces/${session.space.slug}`} className="hover:text-tungsten">{session.space.name}</Link></span>
          {LIVE_IS_DEMO && <MockBadge>Preview: sample session</MockBadge>}
        </p>
        <h1 className="font-display text-4xl leading-tight">{session.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {session.host && <Avatar member={session.host} size="sm" to={memberHref(session.host)} />}
          <span>{session.host ? <><Link to={`/members/${session.host.handle}`} className="font-medium hover:text-tungsten">{session.host.displayName}</Link>{showsAiTag(session.host) && <AiBadge />}</> : 'A host'} <span className="text-muted">· {sessionWhen(session)}</span></span>
          {canEnd && <Button type="button" variant="secondary" className="ml-auto px-3 py-2 text-xs" onClick={() => setEnding(true)}>End session</Button>}
        </div>
        {session.description && <p className="max-w-2xl text-text/85">{session.description}</p>}
      </header>
      {session.status === 'ended' && (
        <Notice>
          This live session has ended.{' '}
          {session.resourceId
            ? <>It’s saved in the <Link to="/resources" className="underline underline-offset-2 hover:text-tungsten">Resource Library</Link> under Live replays, with {session.replayUrl ? 'its replay, ' : ''}the chat and the questions.</>
            : <>Its chat and questions are kept here.</>}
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
  if (session.kind !== 'camera' && session.url === null) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <h2 className="font-display text-2xl">Live is part of Emerging Storyteller and up</h2>
        <p className="text-sm text-muted">Upgrade your membership to watch live sessions, chat and ask questions.</p>
        <ButtonLink to="/settings#membership">See memberships</ButtonLink>
      </Card>
    );
  }
  if (session.kind === 'camera') return <CameraStage session={session} isHost={isHost} />;
  const url = session.status === 'live' ? session.url : session.replayUrl;
  if (!url) return <Card className="p-6 text-sm text-muted">{session.status === 'ended' ? 'Replay not available: this session wasn’t recorded. Its chat and questions are kept here.' : 'This live session has ended.'}</Card>;
  if (session.provider === 'hls' || session.provider === 'video') return <LinkVideo url={url} hls={session.provider === 'hls'} title={session.title} />;
  const info = liveEmbedFromUrl(url);
  // A replay plays here in the platform's own player (YouTube's privacy-enhanced one), with a link out if it won't load
  // (Joey, 2026-11-16: "allow the video on those platforms to be embedded").
  // Twitch replays aren't embedded (Joey, 2026-11-16: "don't include Twitch"): a Twitch link points at the channel,
  // not the recording, so the page links out and keeps the chat and questions.
  if (session.status === 'ended' && info?.provider === 'twitch') {
    return (
      <section aria-label="Replay"><Card className="flex flex-col items-start gap-3 p-6">
        <h2 className="font-display text-2xl">The replay is on Twitch</h2>
        <p className="text-sm text-muted">Twitch keeps past broadcasts on the host’s channel. The chat and questions from this session are kept here.</p>
        <a href={info.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-tungsten px-5 py-3 text-sm font-semibold text-ink hover:brightness-110">Watch on Twitch<span className="sr-only"> (opens in a new tab)</span></a>
      </Card></section>
    );
  }
  if (info && info.player !== 'join') {
    return session.status === 'ended'
      ? <section aria-label="Replay"><MediaEmbed info={info} className="my-0" linkVerb="Watch" /></section>
      : <MediaEmbed info={info} className="my-0" />;
  }
  const site = info?.site ?? hostOf(url);
  return (
    <Card className="flex flex-col items-start gap-3 p-6">
      <h2 className="font-display text-2xl">This session is on {site}</h2>
      <p className="text-sm text-muted">{joinReason(session.provider, site)}</p>
      <p className="text-sm text-muted">Only people who can see this Space get this link. Please don’t share it outside the Collective.</p>
      {session.status === 'live'
        ? <a href={info?.href ?? url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-tungsten px-5 py-3 text-sm font-semibold text-ink hover:brightness-110">Join live<span className="sr-only"> on {site} (opens in a new tab)</span></a>
        : <p className="text-sm">The meeting has ended.</p>}
      {session.status === 'live' && session.provider === 'zoom' && loadZoomMeeting && <ZoomMeetingInPage session={session} />}
    </Card>
  );
}

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return 'another site'; } };

/** Why a link opens in a new tab instead of playing here. */
function joinReason(provider: string | null, site: string): string {
  if (provider === 'zoom') return 'Zoom meetings open in Zoom for now. Zoom’s in-page meeting player needs an older version of the toolkit this site is built on.';
  if (provider === 'other') return `It opens on ${site}, in a new tab. This site only plays links it knows inside the page: a framed page from an unknown site could pass itself off as the Collective or ask for your details.`;
  return `${site} doesn’t let its meetings be shown inside other sites, so it opens in a new tab.`;
}

/** An HLS stream (.m3u8) or a video file, from an "Other" link: plays here, in the browser's own player. */
function LinkVideo({ url, hls, title }: { url: string; hls: boolean; title: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!hls || !video.current) return;
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    hlsPlay(video.current, url, loadHls).then((p) => { if (alive) stop = p.stop; else void p.stop(); }, (e: unknown) => { if (alive) setNote(e instanceof Error ? e.message : 'This stream can’t be played here.'); });
    return () => { alive = false; void stop?.(); };
  }, [hls, url]);
  return (
    <div className="flex flex-col gap-2">
      <video ref={video} className="aspect-video w-full bg-black" controls playsInline autoPlay={hls} src={hls ? undefined : url} aria-label={`Live: ${title}`} />
      {note && <Notice>{note}</Notice>}
    </div>
  );
}

/** Zoom's meeting player in the page, attendee only. Only shown once its SDK can load (it can't yet: see sdkLoaders.ts). */
function ZoomMeetingInPage({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const { viewer } = useViewer();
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
      if (!r.ok || r.credentials?.kind !== 'zoom-meeting' || !root.current) { setNote(r.ok ? 'This meeting can’t be shown here.' : r.error); return; }
      try { const p = await zoomMeetingEmbed(r.credentials, root.current, viewer.member?.displayName ?? 'Member', await load()); if (alive) stop = p.stop; else void p.stop(); }
      catch (e) { if (alive) setNote(e instanceof Error ? e.message : 'This meeting can’t be shown here.'); }
    });
    return () => { alive = false; void stop?.(); };
  }, [on, adapter, session.id, viewer.member?.displayName]);
  return (
    <div className="w-full">
      {!on && <Button type="button" variant="secondary" onClick={() => setOn(true)}>Watch here</Button>}
      <div ref={root} className={on ? 'mt-3 min-h-80 w-full' : 'hidden'} />
      {note && <Notice>{note}</Notice>}
    </div>
  );
}

function Conversation({ session, canModerateHere }: { session: LiveSession; canModerateHere: boolean }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [tab, setTab] = useState<'Chat' | 'Questions'>('Chat');
  const { data: messages = [] } = useQuery({ queryKey: ['live-messages', session.id, account.id, version], queryFn: () => listLiveMessages(viewer, session.id), refetchInterval: 5_000, placeholderData: keepPreviousData });
  const shown = messages.filter((m) => m.kind === (tab === 'Chat' ? 'chat' : 'question'));
  return (
    <Card as="section" className="flex max-h-[36rem] flex-col">
      <TabList tabs={['Chat', 'Questions'] as const} current={tab} onChange={setTab} label="Chat and questions" />
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="flex min-h-0 flex-1 flex-col">
        <ol aria-label={tab === 'Chat' ? 'Chat messages' : 'Questions'} className="flex-1 space-y-3 overflow-y-auto p-4">
          {shown.length === 0 && <li className="text-sm text-muted">{tab === 'Chat' ? 'No messages yet. Say hello.' : 'No questions yet.'}</li>}
          {shown.map((m) => <MessageItem key={m.id} m={m} canModerateHere={canModerateHere} ended={session.status === 'ended'} />)}
        </ol>
        {session.status === 'live' ? <Composer sessionId={session.id} kind={tab === 'Chat' ? 'chat' : 'question'} /> : <p className="border-t border-line p-3 text-xs text-muted">This live session has ended. The chat and questions are kept as they were.</p>}
      </div>
    </Card>
  );
}

function MessageItem({ m, canModerateHere, ended = false }: { m: LiveMessage; canModerateHere: boolean; ended?: boolean }) {
  const { viewer } = useViewer();
  const act = useAdminMutation((action: 'answered' | 'unanswered' | 'hide' | 'show') => moderateLiveMessage(viewer, m.id, action));
  return (
    <li className={clsx('text-sm', m.hidden && 'opacity-60')}>
      <p>
        <span className="font-medium">{m.author?.displayName ?? 'Deleted member'}</span>{showsAiTag(m.author) && <AiBadge />}
        {/* After the session, each message keeps the time it was sent. */}
        <time dateTime={m.createdAt} className="ml-2 text-xs text-muted">{ended ? new Date(m.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : timeAgo(m.createdAt)}</time>
        {m.kind === 'question' && m.answered && <span className="ml-2 text-xs text-tungsten">Answered</span>}
        {m.hidden && <span className="ml-2 text-xs text-muted">Hidden</span>}
      </p>
      <p className="whitespace-pre-wrap text-text/90">{m.body}</p>
      {canModerateHere && (
        <p className="mt-1 flex gap-3 text-xs text-muted">
          {m.kind === 'question' && <button type="button" className="hover:text-tungsten" onClick={() => act.run(m.answered ? 'unanswered' : 'answered')}>{m.answered ? 'Mark not answered' : 'Mark answered'}</button>}
          <button type="button" className="hover:text-tungsten" onClick={() => act.run(m.hidden ? 'show' : 'hide')}>{m.hidden ? 'Restore' : 'Hide'}<span className="sr-only"> message from {m.author?.displayName ?? 'a member'}</span></button>
        </p>
      )}
    </li>
  );
}

function Composer({ sessionId, kind }: { sessionId: string; kind: LiveMessage['kind'] }) {
  const { viewer } = useViewer();
  const id = useId();
  const [body, setBody] = useState('');
  // The text goes with the click itself, so what's sent is what the box shows at that moment.
  const send = useAdminMutation((text: string) => postLiveMessage(viewer, sessionId, kind, text), () => setBody(''));
  const label = kind === 'chat' ? 'Message the chat' : 'Ask a question';
  return (
    <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.run(body); }}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex gap-2">
        <input id={id} className={inputClass} value={body} maxLength={LIVE_LIMITS.message} onChange={(e) => setBody(e.target.value)} placeholder={kind === 'chat' ? 'Say something…' : 'Your question for the host…'} />
        <Button type="submit" disabled={send.pending || !body.trim()} className="px-4 py-2 text-xs">{kind === 'chat' ? 'Send' : 'Ask'}</Button>
      </div>
      <Errors errors={send.errors} />
    </form>
  );
}

function EndDialog({ session, onClose }: { session: LiveSession; onClose: () => void }) {
  const { viewer } = useViewer();
  const id = useId();
  const [replay, setReplay] = useState('');
  const [done, setDone] = useState<string | null | undefined>(undefined);
  const end = useAdminMutation(() => endSession(viewer, session.id, replay), (res) => setDone(res));
  const keepsRecording = session.kind === 'embed' && ['youtube', 'vimeo', 'facebook', 'twitch'].includes(session.provider ?? '');
  return (
    <AdminDialog title="End this session?" description="Chat closes. The replay link goes into this Space’s library, where members can find it later." onClose={onClose}>
      {done !== undefined ? (
        <div className="mt-5 flex flex-col gap-4">
          <Notice tone="success">{done ? 'Ended. The replay is in the Space’s library.' : 'Ended. There was no replay link to save.'}</Notice>
          <div className="flex justify-end"><Button type="button" onClick={onClose}>Close</Button></div>
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); end.run(undefined); }}>
          {session.kind === 'camera' ? <p className="text-sm text-muted">Stop your camera first, so its recording uploads. The replay then goes into this Space’s library.</p> : <label htmlFor={id} className={labelClass}>
            Replay link (optional)
            <input id={id} className={inputClass} value={replay} onChange={(e) => setReplay(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" />
            <span className="font-normal normal-case tracking-normal">{keepsRecording ? 'Leave empty to save the same link: the platform keeps the recording there.' : 'Paste where the recording is kept, if there is one.'}</span>
          </label>}
          <Errors errors={end.errors} />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>Keep going</Button>
            <Button type="submit" disabled={end.pending}>End session</Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
