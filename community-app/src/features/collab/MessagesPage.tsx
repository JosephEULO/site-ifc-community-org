import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  archiveConversation, blockedMembers, COLLAB_IS_DEMO, getConversation, listConversations, markConversationRead, MESSAGE_LIMITS, sendMessage, setBlocked,
  type Conversation,
} from '@/core/collab';
import { chatWithGuide, GUIDE_CHAT_NOTES, GUIDE_CHAT_PERSON } from '@/core/guide';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { DemoAiLine, GuideChatNotice } from './GuideChatNotice';
import { NewMessageButton } from './MessageButton';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { RichText } from '../richtext/RichText';
import { ReportMessageDialog } from './shared';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Your conversations, newest first, with what you haven't read. */
export function ConversationList({ current, onOpen, archived = false, compact = false }: { current?: string; onOpen: (id: string) => void; archived?: boolean; compact?: boolean }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['conversations', viewer.member?.id, archived, version], queryFn: () => listConversations(viewer, archived), refetchInterval: 15_000 });
  const shown = (data ?? []).filter((c) => (archived ? c.archived : true));
  if (!data) return <Skeleton className="m-3 h-24" />;
  if (!shown.length) return <p className="px-4 py-6 text-sm text-muted">{archived ? 'Nothing archived.' : 'No messages yet. Start one from a member’s profile with “Message”.'}</p>;
  return (
    <ul aria-label={archived ? 'Archived conversations' : 'Your conversations'} className="divide-y divide-line">
      {shown.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpen(c.id)} aria-current={current === c.id ? 'true' : undefined}
            className={clsx(compact ? 'px-3 py-2' : 'px-4 py-3', 'flex w-full items-center gap-3 text-left text-sm transition hover:bg-surface-2', current === c.id && 'bg-surface-2')}>
            <Avatar member={c.member} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className={clsx('truncate', c.unread ? 'font-semibold' : 'font-medium')}>{c.member.displayName}{showsAiTag(c.member) && <AiBadge />}</span>
                <span className="shrink-0 text-[11px] text-muted">{timeAgo(c.lastMessageAt)}</span>
              </span>
              <span className={clsx('block truncate text-xs', c.unread ? 'text-text' : 'text-muted')}>{c.lastFromMe ? 'You: ' : ''}{c.lastBody ?? ''}</span>
            </span>
            {c.unread > 0 && <span className="shrink-0 rounded-full bg-tungsten px-1.5 text-[11px] font-semibold text-ink">{c.unread}{' '}<span className="sr-only">unread</span></span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One conversation: the messages, a box to answer, and archive, block and report. */
export function ConversationView({ id, compact = false, onBack }: { id: string; compact?: boolean; onBack?: () => void }) {
  const { viewer } = useViewer();
  const me = viewer.member?.id;
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const fieldId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useQuery({ queryKey: ['conversation', id, me, version], queryFn: () => getConversation(viewer, id), refetchInterval: 8_000 });
  const [text, setText] = useState('');
  const [reporting, setReporting] = useState<string | null>(null);
  const [guideNote, setGuideNote] = useState('');
  const send = useAdminMutation((body: string) => sendMessage(viewer, data!.conversation.member.id, body), () => setText(''));
  // A chat with an AI guide goes through the guide's own path (member-initiated only), and the AI writes the answer.
  const ask = useAdminMutation((body: string) => chatWithGuide(viewer, data!.conversation.member.id, body), (r) => {
    if (r.status === 'sent') { setText(''); setGuideNote(r.replyNote ?? ''); } else setGuideNote(`${GUIDE_CHAT_NOTES[r.status]} ${GUIDE_CHAT_PERSON}`);
  });
  const archive = useAdminMutation((on: boolean) => archiveConversation(viewer, id, on), () => onBack?.());
  const block = useAdminMutation(() => setBlocked(viewer, data!.conversation.member.id, true), () => onBack?.());
  const unread = data?.conversation.unread ?? 0;
  useEffect(() => {
    if (unread > 0) void markConversationRead(viewer, id).then(() => qc.invalidateQueries({ queryKey: ['conversations'] }));
  }, [id, unread, viewer, qc]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [data?.messages.length]);
  if (isLoading) return <Skeleton className="m-3 h-40" />;
  if (!data) return <p className="p-4 text-sm text-muted">This conversation isn’t available.</p>;
  const { conversation: c, messages } = data;
  const isGuide = Boolean(c.member.isAi);
  const busy = send.pending || ask.pending;
  const go = () => { if (text.trim() && !busy) (isGuide ? ask : send).run(text); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        {onBack && <button type="button" onClick={onBack} className="text-sm text-muted hover:text-tungsten" aria-label="Back to your conversations">←</button>}
        <Link to={`/${isGuide && !c.member.isDemo ? 'guides' : 'members'}/${c.member.handle}`} className="flex min-w-0 flex-1 items-center gap-2 hover:text-tungsten"><Avatar member={c.member} size="sm" /><span className="truncate font-medium">{c.member.displayName}</span>{showsAiTag(c.member) && <AiBadge />}</Link>
        {!compact && (
          <div className="flex shrink-0 gap-1">
            <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => archive.run(!c.archived)}>{c.archived ? 'Unarchive' : 'Archive'}</Button>
            <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => { if (window.confirm(`Block ${c.member.displayName}? Neither of you can message the other, and this conversation is hidden. You can unblock them in Settings.`)) block.run(undefined); }}>Block</Button>
          </div>
        )}
      </div>
      {/* Joey's standing rule: every chat with an AI account always shows "Replies are written by AI." The one-time
          guide explainer is extra, never a replacement (code check H3). */}
      {(c.member.isDemo || isGuide) && <DemoAiLine />}
      {!c.member.isDemo && isGuide && !showsAiTag(c.member) && viewer.member && <GuideChatNotice memberId={viewer.member.id} guideId={c.member.id} guideName={c.member.displayName} />}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <ol aria-label={`Messages with ${c.member.displayName}`} className="space-y-3">
        {messages.map((m) => {
          const mine = m.senderId === me;
          return (
            <li key={m.id} className={clsx('group flex flex-col', mine ? 'items-end' : 'items-start')}>
              <div className={clsx('max-w-[85%] px-3 py-2 text-sm', mine ? 'bg-tungsten-soft' : 'border border-line bg-surface-2')}>
                <span className="sr-only">{mine ? 'You' : c.member.displayName}: </span>
                <RichText text={m.body} size="sm" embeds={false} />
              </div>
              <span className="mt-0.5 flex gap-2 text-[11px] text-muted">
                {when(m.createdAt)}
                {!mine && <button type="button" onClick={() => setReporting(m.id)} className="opacity-70 hover:text-tungsten hover:opacity-100 focus:opacity-100">Report{' '}<span className="sr-only">this message</span></button>}
              </span>
            </li>
          );
        })}
      </ol>
      <div ref={endRef} />
      </div>
      {c.canReply ? (
        <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <label htmlFor={fieldId} className="sr-only">Message {c.member.displayName}</label>
          <textarea id={fieldId} rows={compact ? 1 : 2} maxLength={MESSAGE_LIMITS.body} value={text} onChange={(e) => setText(e.target.value)} className={clsx(inputClass, 'resize-none')}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} placeholder="Write a message. Never share passwords or card numbers." />
          <Button type="submit" className="px-4 py-2" disabled={busy || !text.trim()}>Send</Button>
        </form>
      ) : isGuide ? (
        <p className="border-t border-line p-3 text-xs text-muted">{GUIDE_CHAT_NOTES.off} {GUIDE_CHAT_PERSON}</p>
      ) : (
        <p className="border-t border-line p-3 text-xs text-muted">{c.member.displayName} isn’t taking messages from you right now.</p>
      )}
      {isGuide && (guideNote || showsAiTag(c.member)) && <p role="status" className="px-3 text-xs text-muted">{guideNote || <>An AI writes these replies. You can always reach a person through <Link to="/help" className="text-tungsten underline-offset-4 hover:underline">Help</Link>.</>}</p>}
      <div className="px-3"><Errors errors={[...send.errors, ...ask.errors, ...archive.errors, ...block.errors]} /></div>
      {reporting && <ReportMessageDialog target={{ directMessageId: reporting }} onClose={() => setReporting(null)} />}
    </div>
  );
}

/** Messages (milestone 9): direct messages between two members, kept by each member's “Who can message me”. */
export function MessagesPage() {
  const { viewer } = useViewer();
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  if (!viewer.member) return <EmptyState page title="Sign in to see your messages" action={<ButtonLink to="/sign-in" variant="secondary">Sign in</ButtonLink>} />;
  return (
    <div>
      <PageHeader eyebrow="Connect" title="Messages" actions={<div className="flex items-center gap-2">{COLLAB_IS_DEMO && <MockBadge>Sample messages</MockBadge>}<NewMessageButton /></div>}>
        Private conversations between two members. Who can write to you is in Settings, Privacy.
      </PageHeader>
      <Card className="grid h-[min(40rem,calc(100dvh-14rem))] overflow-hidden md:grid-cols-[18rem_1fr]">
        <div className={clsx('min-h-0 overflow-y-auto border-line md:border-r', id && 'hidden md:block')}>
          <div className="flex gap-1 border-b border-line p-2 text-xs">
            <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)} className={clsx('px-2 py-1', !archived ? 'text-tungsten' : 'text-muted hover:text-text')}>Inbox</button>
            <button type="button" aria-pressed={archived} onClick={() => setArchived(true)} className={clsx('px-2 py-1', archived ? 'text-tungsten' : 'text-muted hover:text-text')}>Archived</button>
          </div>
          <ConversationList current={id} archived={archived} onOpen={(c) => navigate(`/messages/${c}`)} />
        </div>
        <div className={clsx('min-h-0', !id && 'hidden md:block')}>
          {id ? <ConversationView key={id} id={id} onBack={() => navigate('/messages')} /> : <p className="p-6 text-sm text-muted">Choose a conversation, or start one with New message.</p>}
        </div>
      </Card>
    </div>
  );
}

/** Settings, Privacy: the members you blocked, with an Unblock button each. */
export function BlockedMembers() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['blocked', viewer.member?.id, version], queryFn: () => blockedMembers(viewer) });
  const unblock = useAdminMutation((memberId: string) => setBlocked(viewer, memberId, false));
  if (!data?.length) return <p className="text-sm text-muted">You haven’t blocked anyone.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {data.map((m) => <li key={m.id} className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2"><Avatar member={m} size="sm" />{m.displayName}</span><Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => unblock.run(m.id)}>Unblock{' '}<span className="sr-only">{m.displayName}</span></Button></li>)}
    </ul>
  );
}

export type { Conversation };
