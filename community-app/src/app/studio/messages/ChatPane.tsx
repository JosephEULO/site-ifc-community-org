import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  archiveConversation, deleteConversationForMe, deleteMessageForMe, getConversation, markConversationRead, MESSAGE_LIMITS, sendMessage, setBlocked, type DirectMessage,
} from '@/core/collab';
import { isModuleOn } from '@/core/api';
import { chatWithGuide, GUIDE_CHAT_NOTES, guideChatPerson } from '@/core/guide';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, Avatar, Icon, showsAiTag, Skeleton } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useOnline } from '@/features/community/OnlinePresence';
import { DemoAiLine, GuideChatNotice } from '@/features/collab/GuideChatNotice';
import { ReportMessageDialog } from '@/features/collab/shared';
import { RichText } from '@/features/richtext/RichText';
import { CallButtons } from './CallButtons';
import { StudioIcon } from './icons';
import { fmtDateTime, fmtTime, Trans, useT } from '@/core/i18n';
import { MessageClip } from '@/features/messenger/MessageClip';
import { TranslatedRichText } from '@/features/languages/Translated';

/** "10:24 AM" today, "Nov 12, 10:24 AM" before that. */
function stamp(iso: string) {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return today ? fmtTime(d) : fmtDateTime(d, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** A call invite in a message ("…/meetings/<id>"), so the chat can show a Join button that stays in the app. */
const meetingIn = (body: string) => /\/meetings\/([A-Za-z0-9-]+)/.exec(body)?.[1] ?? null;

const menuItem = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-text outline-none data-[highlighted]:bg-surface';

/**
 * The right side of the messages panel: who you're talking to, the call buttons and a "…" menu (archive, block, report),
 * the messages (yours in gold on the right, theirs dark on the left) and the composer. Opening it marks it read.
 */
export function ChatPane({ id, onBack, onClosed, onCall }: { id: string; onBack?: () => void; onClosed: () => void; onCall: (meetingId: string) => void }) {
  const { viewer } = useViewer();
  const me = viewer.member;
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const fieldId = useId();
  const { t } = useT('studio');
  const endRef = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useQuery({ queryKey: ['conversation', id, me?.id, version], queryFn: () => getConversation(viewer, id), refetchInterval: 8_000, placeholderData: keepPreviousData });
  const [text, setText] = useState('');
  const [reporting, setReporting] = useState<string | null>(null);
  const [guideNote, setGuideNote] = useState('');
  const online = useOnline((s) => (data ? s.ids.has(data.conversation.member.id) : false));
  const send = useAdminMutation((body: string) => sendMessage(viewer, data!.conversation.member.id, body), () => setText(''));
  // A chat with an AI guide goes through the guide's own path, as on the full Messages page.
  const ask = useAdminMutation((body: string) => chatWithGuide(viewer, data!.conversation.member.id, body), (r) => {
    if (r.status === 'sent') { setText(''); setGuideNote(r.replyNote ?? ''); } else setGuideNote(`${GUIDE_CHAT_NOTES[r.status]} ${guideChatPerson()}`);
  });
  const archive = useAdminMutation((on: boolean) => archiveConversation(viewer, id, on), () => onClosed());
  const block = useAdminMutation(() => setBlocked(viewer, data!.conversation.member.id, true), () => onClosed());
  // Delete for yourself (delete_notifications_messages, off to start): the other person keeps their copy.
  const canDelete = isModuleOn('delete_notifications_messages');
  const removeMessage = useAdminMutation((messageId: string) => deleteMessageForMe(viewer, id, messageId));
  const removeChat = useAdminMutation(() => deleteConversationForMe(viewer, id), () => { qc.invalidateQueries({ queryKey: ['conversations'] }); onClosed(); });

  const unread = data?.conversation.unread ?? 0;
  useEffect(() => {
    if (unread > 0) {
      void markConversationRead(viewer, id).then(() => Promise.all(
        ['conversations', 'conversation', 'unread-messages', 'studio-panel'].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      ));
    }
  }, [id, unread, viewer, qc]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [data?.messages.length]);

  if (isLoading) return <Skeleton className="m-4 h-40" />;
  if (!data) return <p className="p-6 text-sm text-muted">{t('Chat.unavailable')}</p>;
  const { conversation: c, messages } = data;
  const them = c.member;
  const isGuide = Boolean(them.isAi);
  const busy = send.pending || ask.pending;
  const go = () => { if (text.trim() && !busy) (isGuide ? ask : send).run(text); };
  const lastFromThem = [...messages].reverse().find((m) => m.senderId !== me?.id);
  const profile = `/${isGuide && !them.isDemo ? 'guides' : 'members'}/${them.handle}`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        {onBack && (
          <button type="button" onClick={onBack} className="grid size-9 place-items-center rounded-full text-muted hover:text-tungsten" aria-label={t('Chat.back')}>
            <StudioIcon name="back" className="size-5" />
          </button>
        )}
        <Link to={profile} className="flex min-w-0 flex-1 items-center gap-3 hover:text-tungsten">
          <Avatar member={them} size="md" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 truncate font-semibold">{them.displayName}{showsAiTag(them) && <AiBadge />}</span>
            {online && <span className="flex items-center gap-1.5 text-xs text-success"><span className="size-2 rounded-full bg-success" aria-hidden />{t('Chat.onlineNow')}</span>}
          </span>
        </Link>
        <CallButtons conversation={c} onStarted={onCall} />
        <Dropdown.Root modal={false}>
          <Dropdown.Trigger className="grid size-10 place-items-center rounded-full text-text hover:text-tungsten" aria-label={t('Chat.more', { name: them.displayName })}>
            <Icon name="more" className="size-5" />
          </Dropdown.Trigger>
          <Dropdown.Portal>
            <Dropdown.Content align="end" sideOffset={6} className="z-[70] w-56 rounded-xl border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
              <Dropdown.Item asChild><Link to={profile} className={menuItem}>{t('Chat.viewProfile')}</Link></Dropdown.Item>
              <Dropdown.Item className={menuItem} onSelect={() => archive.run(!c.archived)}>{c.archived ? t('Chat.unarchive') : t('Chat.archive')}</Dropdown.Item>
              {!isGuide && (
                <Dropdown.Item className={menuItem} onSelect={() => { if (window.confirm(t('Chat.blockConfirm', { name: them.displayName }))) block.run(undefined); }}>
                  {t('Chat.block')}
                </Dropdown.Item>
              )}
              {lastFromThem && <Dropdown.Item className={menuItem} onSelect={() => setReporting(lastFromThem.id)}>{t('Chat.reportLast')}</Dropdown.Item>}
              {canDelete && (
                <Dropdown.Item className={menuItem} onSelect={() => { if (window.confirm(t('Chat.deleteChatConfirm', { name: them.displayName }))) removeChat.run(undefined); }}>
                  {t('Chat.deleteChat')}
                </Dropdown.Item>
              )}
            </Dropdown.Content>
          </Dropdown.Portal>
        </Dropdown.Root>
      </div>

      {/* Every chat with an AI account always shows "Replies are written by AI." (Joey's rule, code check H3). */}
      {(them.isDemo || isGuide) && <DemoAiLine />}
      {!them.isDemo && isGuide && !showsAiTag(them) && me && <GuideChatNotice memberId={me.id} guideId={them.id} guideName={them.displayName} />}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <ol aria-label={t('Chat.messagesWith', { name: them.displayName })} className="flex flex-col gap-4">
          {messages.map((m) => <Bubble key={m.id} message={m} mine={m.senderId === me?.id} them={them} profile={profile} onReport={() => setReporting(m.id)}
            onDelete={canDelete ? () => { if (window.confirm(t('Chat.deleteMessageConfirm', { name: them.displayName }))) removeMessage.run(m.id); } : undefined} />)}
        </ol>
        <div ref={endRef} />
      </div>

      {c.canReply ? (
        <form className="flex items-center gap-3 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <label htmlFor={fieldId} className="sr-only">{t('Chat.messageTo', { name: them.displayName })}</label>
          <textarea
            id={fieldId}
            rows={1}
            maxLength={MESSAGE_LIMITS.body}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }}
            placeholder={t('Chat.placeholder')}
            className="min-h-10 flex-1 resize-none rounded-full border border-line bg-[var(--color-input)] px-4 py-2.5 text-sm text-text placeholder:text-muted focus:border-tungsten/70 focus:outline-none"
          />
          <button type="submit" disabled={busy || !text.trim()} aria-label={t('Chat.send')} className="grid h-10 w-12 shrink-0 place-items-center rounded-lg bg-tungsten text-ink transition hover:brightness-110 disabled:opacity-50">
            <StudioIcon name="send" className="size-5" />
          </button>
        </form>
      ) : (
        <p className="border-t border-line p-3 text-xs text-muted">{isGuide ? `${GUIDE_CHAT_NOTES.off} ${guideChatPerson()}` : t('Chat.notTaking', { name: them.displayName })}</p>
      )}
      {isGuide && (guideNote || showsAiTag(them)) && <p role="status" className="px-3 pb-2 text-xs text-muted">{guideNote || <Trans t={t} i18nKey="Chat.aiWrites" components={{ a: <Link to="/help" className="text-tungsten underline-offset-4 hover:underline" /> }} />}</p>}
      <div className="px-3"><Errors errors={[...send.errors, ...ask.errors, ...archive.errors, ...block.errors, ...removeMessage.errors, ...removeChat.errors]} /></div>
      {reporting && <ReportMessageDialog target={{ directMessageId: reporting }} onClose={() => setReporting(null)} />}
    </div>
  );
}

function Bubble({ message: m, mine, them, profile, onReport, onDelete }: { message: DirectMessage; mine: boolean; them: { displayName: string; avatar: Parameters<typeof Avatar>[0]['member']['avatar'] }; profile?: string; onReport: () => void; onDelete?: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studio');
  const meeting = meetingIn(m.body);
  return (
    <li className={clsx('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
      {mine ? viewer.member && <Avatar member={viewer.member} size="sm" /> : <Avatar member={them} to={profile} size="sm" />}
      <div className={clsx('flex max-w-[78%] flex-col gap-1', mine ? 'items-end' : 'items-start')}>
        {m.clip ? <MessageClip clip={m.clip} from={mine ? t('Chat.you') : them.displayName} /> : <div className={clsx('rounded-2xl px-4 py-2.5 text-sm', mine ? 'rounded-br-md bg-tungsten text-ink [&_.mention]:text-ink [&_strong]:text-ink [&_a]:text-ink [&_a]:underline' : 'rounded-bl-md border border-line bg-surface-2 text-text')}>
          <span className="sr-only">{mine ? t('Chat.you') : them.displayName}: </span>
          {mine ? <RichText text={m.body} size="sm" embeds={false} /> : <TranslatedRichText kind="message" id={m.id} text={m.body} size="sm" embeds={false} />}
          {meeting && <Link to={`/meetings/${meeting}`} className={clsx('mt-2 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold', mine ? 'bg-ink text-tungsten' : 'bg-tungsten text-ink')}><StudioIcon name="video" className="size-4" />{t('Chat.joinCall')}</Link>}
        </div>}
        <span className="flex gap-2 text-[11px] text-muted">
          <time dateTime={m.createdAt}>{stamp(m.createdAt)}</time>
          {!mine && <button type="button" onClick={onReport} className="hover:text-tungsten">{t('Chat.report')}<span className="sr-only">{t('Chat.thisMessage')}</span></button>}
          {onDelete && <button type="button" onClick={onDelete} className="hover:text-tungsten">{t('Chat.delete')}<span className="sr-only">{t('Chat.thisMessage')}</span></button>}
        </span>
      </div>
    </li>
  );
}
