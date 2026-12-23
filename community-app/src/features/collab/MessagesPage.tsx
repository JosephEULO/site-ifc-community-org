import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  archiveConversation, deleteConversationForMe, deleteMessageForMe, blockedMembers, COLLAB_IS_DEMO, getConversation, listConversations, markConversationRead, MESSAGE_LIMITS, sendMessage, setBlocked,
  type Conversation,
} from '@/core/collab';
import { chatWithGuide } from '@/core/guide';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { DemoAiLine, GuideChatNotice } from './GuideChatNotice';
import { GuideMemoryNotes } from './GuideMemoryNotes';
import { NewMessageButton } from './MessageButton';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { RichText } from '../richtext/RichText';
import { ReportMessageDialog } from './shared';
import { useCollabLabels } from './labels';
import { fmtDateTime, Trans, useT } from '@/core/i18n';
import { TranslatedRichText } from '@/features/languages/Translated';
import { ChatHeadCallButtons } from '@/features/messenger/ChatHeadParts';
import { MessageClip, useClipWords } from '@/features/messenger/MessageClip';
import { useChatHeadsOn } from '@/features/messenger/CallLayer';

const when = (iso: string) => fmtDateTime(iso, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Your conversations, newest first, with what you haven't read. */
export function ConversationList({ current, onOpen, archived = false, compact = false }: { current?: string; onOpen: (id: string) => void; archived?: boolean; compact?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const clipWords = useClipWords();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['conversations', viewer.member?.id, archived, version], queryFn: () => listConversations(viewer, archived), refetchInterval: 15_000 });
  const shown = (data ?? []).filter((c) => (archived ? c.archived : true));
  if (!data) return <Skeleton className="m-3 h-24" />;
  if (!shown.length) return <p className="px-4 py-6 text-sm text-muted">{archived ? t('ConversationList.noneArchived') : isModuleOn('message_member_search') ? t('ConversationList.noneSearch') : t('ConversationList.none')}</p>;
  return (
    <ul aria-label={archived ? t('ConversationList.archivedLabel') : t('ConversationList.label')} className="divide-y divide-line">
      {shown.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpen(c.id)} aria-current={current === c.id ? 'true' : undefined}
            className={clsx(compact ? 'px-3 py-2' : 'px-4 py-3', 'flex w-full items-center gap-3 text-start text-sm transition hover:bg-surface-2', current === c.id && 'bg-surface-2')}>
            <Avatar member={c.member} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className={clsx('truncate', c.unread ? 'font-semibold' : 'font-medium')}>{c.member.displayName}{showsAiTag(c.member) && <AiBadge />}</span>
                <span className="shrink-0 text-[11px] text-muted">{timeAgo(c.lastMessageAt)}</span>
              </span>
              <span className={clsx('block truncate text-xs', c.unread ? 'text-text' : 'text-muted')}>{c.lastFromMe ? t('ConversationList.you') : ''}{c.lastClip ? clipWords(c.lastClip) : c.lastBody === '' ? t('ConversationList.photo') : c.lastBody ?? ''}</span>
            </span>
            {c.unread > 0 && <span className="shrink-0 rounded-full bg-tungsten px-1.5 text-[11px] font-semibold text-ink">{c.unread}{' '}<span className="sr-only">{t('ConversationList.unread')}</span></span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One conversation: the messages, a box to answer, and archive, block and report. */
export function ConversationView({ id, compact = false, onBack }: { id: string; compact?: boolean; onBack?: () => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const me = viewer.member?.id;
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const fieldId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useQuery({ queryKey: ['conversation', id, me, version], queryFn: () => getConversation(viewer, id), refetchInterval: 8_000 });
  const [text, setText] = useState('');
  const [reporting, setReporting] = useState<string | null>(null);
  const [guideNote, setGuideNote] = useState('');
  // Messenger chat heads (messenger_chat_heads): the same Call and Video call buttons as the docked windows (MSG-002).
  const heads = useChatHeadsOn();
  const [callNote, setCallNote] = useState('');
  const send = useAdminMutation((body: string) => sendMessage(viewer, data!.conversation.member.id, body), () => setText(''));
  // A chat with an AI guide goes through the guide's own path (member-initiated only), and the AI writes the answer.
  const ask = useAdminMutation((body: string) => chatWithGuide(viewer, data!.conversation.member.id, body), (r) => {
    if (r.status === 'sent') { setText(''); setGuideNote(r.replyNote ?? ''); } else setGuideNote(L.guideNote(r.status));
  });
  const archive = useAdminMutation((on: boolean) => archiveConversation(viewer, id, on), () => onBack?.());
  const block = useAdminMutation(() => setBlocked(viewer, data!.conversation.member.id, true), () => onBack?.());
  // Delete for yourself (delete_notifications_messages, off to start): the other person keeps their copy.
  const canDelete = isModuleOn('delete_notifications_messages');
  const removeMessage = useAdminMutation((messageId: string) => deleteMessageForMe(viewer, id, messageId));
  const removeChat = useAdminMutation(() => deleteConversationForMe(viewer, id), () => { qc.invalidateQueries({ queryKey: ['conversations'] }); onBack?.(); });
  const unread = data?.conversation.unread ?? 0;
  useEffect(() => {
    if (unread > 0) void markConversationRead(viewer, id).then(() => qc.invalidateQueries({ queryKey: ['conversations'] }));
  }, [id, unread, viewer, qc]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [data?.messages.length]);
  if (isLoading) return <Skeleton className="m-3 h-40" />;
  if (!data) return <p className="p-4 text-sm text-muted">{t('ConversationView.unavailable')}</p>;
  const { conversation: c, messages } = data;
  const isGuide = Boolean(c.member.isAi);
  const busy = send.pending || ask.pending;
  const go = () => { if (text.trim() && !busy) (isGuide ? ask : send).run(text); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* With the call buttons, the text actions take their own line so the name and both icons always fit. */}
      <div className={clsx('flex items-center border-b border-line px-4', heads && !isGuide ? 'flex-wrap gap-x-3 gap-y-1 py-2' : 'gap-3 py-3')}>
        {onBack && <button type="button" onClick={onBack} className="text-sm text-muted hover:text-tungsten" aria-label={t('ConversationView.back')}>←</button>}
        <Link to={`/${isGuide && !c.member.isDemo ? 'guides' : 'members'}/${c.member.handle}`} className="flex min-w-0 flex-1 items-center gap-2 hover:text-tungsten"><Avatar member={c.member} size="sm" /><span className="truncate font-medium">{c.member.displayName}</span>{showsAiTag(c.member) && <AiBadge />}</Link>
        {heads && !isGuide && <div className="flex shrink-0 items-center"><ChatHeadCallButtons member={c.member} canCall={c.canReply} onNote={setCallNote} /></div>}
        {(!compact || canDelete) && (
          <div className={clsx('flex shrink-0 flex-wrap justify-end gap-1', heads && !isGuide && 'w-full')}>
            {!compact && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => archive.run(!c.archived)}>{c.archived ? t('ConversationView.unarchive') : t('ConversationView.archive')}</Button>}
            {!compact && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => { if (window.confirm(t('ConversationView.confirmBlock', { name: c.member.displayName }))) block.run(undefined); }}>{t('ConversationView.block')}</Button>}
            {canDelete && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => { if (window.confirm(t('ConversationView.deleteChatConfirm', { name: c.member.displayName }))) removeChat.run(undefined); }}>{t('ConversationView.deleteChat')}</Button>}
          </div>
        )}
      </div>
      {heads && callNote && <p role="status" className="border-b border-line px-4 py-2 text-xs text-muted">{callNote}</p>}
      {/* Joey's standing rule: every chat with an AI account always shows "Replies are written by AI." The one-time
          guide explainer is extra, never a replacement (code check H3). */}
      {(c.member.isDemo || isGuide) && <DemoAiLine />}
      {!c.member.isDemo && isGuide && !showsAiTag(c.member) && viewer.member && <GuideChatNotice memberId={viewer.member.id} guideId={c.member.id} guideName={c.member.displayName} />}
      {!c.member.isDemo && isGuide && viewer.member && <GuideMemoryNotes guideProfileId={c.member.id} guideName={c.member.displayName} />}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <ol aria-label={t('ConversationView.messagesWith', { name: c.member.displayName })} className="space-y-3">
        {messages.map((m) => {
          const mine = m.senderId === me;
          return (
            <li key={m.id} className={clsx('group flex flex-col', mine ? 'items-end' : 'items-start')}>
              {m.clip ? <MessageClip clip={m.clip} from={mine ? t('ConversationView.youSaid') : c.member.displayName} /> : <div className={clsx('max-w-[85%] px-3 py-2 text-sm', mine ? 'bg-tungsten-soft' : 'border border-line bg-surface-2')}>
                <span className="sr-only">{mine ? t('ConversationView.youSaid') : c.member.displayName}: </span>
                {mine ? <RichText text={m.body} size="sm" embeds={false} /> : <TranslatedRichText kind="message" id={m.id} text={m.body} size="sm" embeds={false} />}
              </div>}
              <span className="mt-0.5 flex gap-2 text-[11px] text-muted">
                {when(m.createdAt)}
                {!mine && <button type="button" onClick={() => setReporting(m.id)} className="opacity-70 hover:text-tungsten hover:opacity-100 focus:opacity-100">{t('ConversationView.report')}{' '}<span className="sr-only">{t('ConversationView.thisMessage')}</span></button>}
                {canDelete && <button type="button" onClick={() => { if (window.confirm(t('ConversationView.deleteMessageConfirm', { name: c.member.displayName }))) removeMessage.run(m.id); }} className="opacity-70 hover:text-tungsten hover:opacity-100 focus:opacity-100">{t('ConversationView.delete')}{' '}<span className="sr-only">{t('ConversationView.thisMessage')}</span></button>}
              </span>
            </li>
          );
        })}
      </ol>
      <div ref={endRef} />
      </div>
      {c.canReply ? (
        <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <label htmlFor={fieldId} className="sr-only">{t('ConversationView.messageField', { name: c.member.displayName })}</label>
          <textarea id={fieldId} rows={compact ? 1 : 2} maxLength={MESSAGE_LIMITS.body} value={text} onChange={(e) => setText(e.target.value)} className={clsx(inputClass, 'resize-none')}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} placeholder={t('ConversationView.placeholder')} />
          <Button type="submit" className="px-4 py-2" disabled={busy || !text.trim()}>{t('common:send')}</Button>
        </form>
      ) : isGuide ? (
        <p className="border-t border-line p-3 text-xs text-muted">{L.guideNote('off')}</p>
      ) : (
        <p className="border-t border-line p-3 text-xs text-muted">{t('ConversationView.notTaking', { name: c.member.displayName })}</p>
      )}
      {isGuide && (guideNote || showsAiTag(c.member)) && <p role="status" className="px-3 text-xs text-muted">{guideNote || <Trans t={t} i18nKey="ConversationView.aiWrites" components={{ a: <Link to="/help" className="text-tungsten underline-offset-4 hover:underline" /> }} />}</p>}
      <div className="px-3"><Errors errors={[...send.errors, ...ask.errors, ...archive.errors, ...block.errors, ...removeMessage.errors, ...removeChat.errors]} /></div>
      {reporting && <ReportMessageDialog target={{ directMessageId: reporting }} onClose={() => setReporting(null)} />}
    </div>
  );
}

/** Messages (milestone 9): direct messages between two members, kept by each member's “Who can message me”. */
export function MessagesPage() {
  const { viewer } = useViewer();
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useT('collab');
  const [archived, setArchived] = useState(false);
  if (!viewer.member) return <EmptyState page title={t('MessagesPage.signIn')} action={<ButtonLink to="/sign-in" variant="secondary">{t('MessagesPage.signInButton')}</ButtonLink>} />;
  return (
    <div>
      <PageHeader eyebrow={t('MessagesPage.eyebrow')} title={t('MessagesPage.title')} actions={<div className="flex flex-wrap items-center gap-2">{COLLAB_IS_DEMO && <MockBadge>{t('MessagesPage.sample')}</MockBadge>}<NewMessageButton /></div>}>
        {t('MessagesPage.intro')}
      </PageHeader>
      <Card className="grid h-[min(40rem,calc(100dvh-14rem))] overflow-hidden md:grid-cols-[18rem_1fr]">
        <div className={clsx('min-h-0 overflow-y-auto border-line md:border-r', id && 'hidden md:block')}>
          <div className="flex gap-1 border-b border-line p-2 text-xs">
            <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)} className={clsx('px-2 py-1', !archived ? 'text-tungsten' : 'text-muted hover:text-text')}>{t('MessagesPage.inbox')}</button>
            <button type="button" aria-pressed={archived} onClick={() => setArchived(true)} className={clsx('px-2 py-1', archived ? 'text-tungsten' : 'text-muted hover:text-text')}>{t('MessagesPage.archived')}</button>
          </div>
          <ConversationList current={id} archived={archived} onOpen={(c) => navigate(`/messages/${c}`)} />
        </div>
        <div className={clsx('min-h-0', !id && 'hidden md:block')}>
          {id ? <ConversationView key={id} id={id} onBack={() => navigate('/messages')} /> : <p className="p-6 text-sm text-muted">{t('MessagesPage.choose')}</p>}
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
  const { t } = useT('collab');
  if (!data?.length) return <p className="text-sm text-muted">{t('BlockedMembers.none')}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {data.map((m) => <li key={m.id} className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2"><Avatar member={m} size="sm" />{m.displayName}</span><Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => unblock.run(m.id)}>{t('BlockedMembers.unblock')}{' '}<span className="sr-only">{m.displayName}</span></Button></li>)}
    </ul>
  );
}

export type { Conversation };
