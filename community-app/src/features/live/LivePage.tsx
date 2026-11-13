import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  cameraAdapter, endSession, getSession, LIVE_IS_DEMO, LIVE_LIMITS, liveAccess, listLiveMessages, moderateLiveMessage, postLiveMessage,
  type LiveMessage, type LiveSession,
} from '@/core/live';
import { liveEmbedFromUrl } from '@/core/richtext';
import { timeAgo } from '@/core/format';
import { canModerate } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, Button, ButtonLink, Card, EmptyState, Icon, MockBadge, Notice, Skeleton, TabList, panelId, tabId } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { MediaEmbed } from '@/features/richtext/MediaEmbed';
import { LiveAvatar, LiveDot, sessionWhen } from './LiveParts';

/** A Live session's watch page: the player (or "Join live"), a chat and a questions box (plan 2l, item 11). */
export function LivePage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: session, isLoading } = useQuery({ queryKey: ['live-session', id, account.id, version], queryFn: () => getSession(viewer, id), enabled: Boolean(viewer.member), refetchInterval: 30_000, placeholderData: keepPreviousData });
  const { data: access } = useQuery({ queryKey: ['live-access', session?.space.id, account.id, version], queryFn: () => liveAccess(viewer, session?.space.id), enabled: Boolean(session), placeholderData: keepPreviousData });
  const [ending, setEnding] = useState(false);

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
          {session.host && <LiveAvatar member={session.host} live={session.status === 'live'} size="sm" />}
          <span>{session.host ? <><Link to={`/members/${session.host.handle}`} className="font-medium hover:text-tungsten">{session.host.displayName}</Link>{session.host.isAi && <AiBadge />}</> : 'A host'} <span className="text-muted">· {sessionWhen(session)}</span></span>
          {canEnd && <Button type="button" variant="secondary" className="ml-auto px-3 py-2 text-xs" onClick={() => setEnding(true)}>End session</Button>}
        </div>
        {session.description && <p className="max-w-2xl text-text/85">{session.description}</p>}
      </header>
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
        <h2 className="font-display text-2xl">Live is part of Aspiring Storyteller and up</h2>
        <p className="text-sm text-muted">Upgrade your membership to watch live sessions, chat and ask questions.</p>
        <ButtonLink to="/settings#membership">See memberships</ButtonLink>
      </Card>
    );
  }
  if (session.kind === 'camera') return <CameraStage session={session} isHost={isHost} />;
  const url = session.status === 'live' ? session.url : session.replayUrl;
  if (!url) return <Card className="p-6 text-sm text-muted">This session has ended{session.resourceId ? '. Its replay is in the Space’s library.' : '.'}</Card>;
  const info = liveEmbedFromUrl(url);
  if (info?.player === 'join') {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <h2 className="font-display text-2xl">This session is on {info.site}</h2>
        <p className="text-sm text-muted">Only people who can see this Space get this link. Please don’t share it outside the Collective.</p>
        {session.status === 'live'
          ? <a href={info.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-tungsten px-5 py-3 text-sm font-semibold text-ink hover:brightness-110">Join live<span className="sr-only"> on {info.site} (opens in a new tab)</span></a>
          : <p className="text-sm">The meeting has ended.</p>}
      </Card>
    );
  }
  return <MediaEmbed info={info} className="my-0" />;
}

function CameraStage({ session, isHost }: { session: LiveSession; isHost: boolean }) {
  const adapter = cameraAdapter();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void adapter.join(session.id).then((r) => { if (alive) setNote(r.ok ? adapter.label : r.error); });
    return () => { alive = false; };
  }, [adapter, session.id]);
  return (
    <Card className="grid aspect-video place-items-center bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
      <span className="flex flex-col items-center gap-3">
        <Icon name="film" className="size-8 text-muted" />
        <span className="font-display text-xl">{isHost ? 'Your camera' : 'Camera stream'}</span>
        <span className="max-w-sm text-sm text-muted">{note ?? 'Connecting…'}</span>
      </span>
    </Card>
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
          {shown.map((m) => <MessageItem key={m.id} m={m} canModerateHere={canModerateHere} />)}
        </ol>
        {session.status === 'live' ? <Composer sessionId={session.id} kind={tab === 'Chat' ? 'chat' : 'question'} /> : <p className="border-t border-line p-3 text-xs text-muted">This session has ended.</p>}
      </div>
    </Card>
  );
}

function MessageItem({ m, canModerateHere }: { m: LiveMessage; canModerateHere: boolean }) {
  const { viewer } = useViewer();
  const act = useAdminMutation((action: 'answered' | 'unanswered' | 'hide' | 'show') => moderateLiveMessage(viewer, m.id, action));
  return (
    <li className={clsx('text-sm', m.hidden && 'opacity-60')}>
      <p>
        <span className="font-medium">{m.author?.displayName ?? 'Deleted member'}</span>{m.author?.isAi && <AiBadge />}
        <span className="ml-2 text-xs text-muted">{timeAgo(m.createdAt)}</span>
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
  const send = useAdminMutation(() => postLiveMessage(viewer, sessionId, kind, body), () => setBody(''));
  const label = kind === 'chat' ? 'Message the chat' : 'Ask a question';
  return (
    <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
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
          <label htmlFor={id} className={labelClass}>
            Replay link (optional)
            <input id={id} className={inputClass} value={replay} onChange={(e) => setReplay(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" />
            <span className="font-normal normal-case tracking-normal">{keepsRecording ? 'Leave empty to save the same link: the platform keeps the recording there.' : 'Paste where the recording is kept, if there is one.'}</span>
          </label>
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
