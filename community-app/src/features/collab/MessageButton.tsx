import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { canMessage, conversationWith, findMessageRecipients, MESSAGE_LIMITS, messageAccess, recipientQuery, sendMessage, type MemberCard, type RecipientCard } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { findMentionCandidates, isModuleOn } from '@/core/api';
import { AiBadge, showsAiTag, Avatar, Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { chatWithGuide } from '@/core/guide';
import { useT } from '@/core/i18n';
import { useCollabLabels } from './labels';

/**
 * “Message” on a member's profile: opens your conversation, or a first message if you have none. Hidden when they don't take
 * messages from you. A Demo Content person always takes messages while the module is on; an AI writes their replies.
 */
export function MessageButton({ member }: { member: MemberCard }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const version = useSession((s) => s.storeVersion);
  const allowed = messageAccess(viewer).canUse && viewer.member?.id !== member.id;
  const { data: can } = useQuery({ queryKey: ['can-message', member.id, viewer.member?.id, version], queryFn: () => canMessage(viewer, member.id), enabled: allowed && !member.isDemo });
  const { data: existing } = useQuery({ queryKey: ['conversation-with', member.id, viewer.member?.id, version], queryFn: () => conversationWith(viewer, member.id), enabled: allowed });
  const [writing, setWriting] = useState(false);
  const { t } = useT('collab');
  if (!allowed || (!can && !existing && !member.isDemo)) return null;
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => (existing ? navigate(`/messages/${existing}`) : setWriting(true))}>{t('MessageButton.message')}{' '}<span className="sr-only">{member.displayName}</span></Button>
      {writing && <FirstMessageDialog member={member} onClose={() => setWriting(false)} onSent={(id) => navigate(`/messages/${id}`)} />}
    </>
  );
}

export function FirstMessageDialog({ member, onClose, onSent }: { member: MemberCard; onClose: () => void; onSent: (conversationId: string) => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const send = useAdminMutation(() => sendMessage(viewer, member.id, body), onSent);
  // A demo person's replies come from an AI, through the guide chat (member-initiated only).
  const ask = useAdminMutation(() => chatWithGuide(viewer, member.id, body), (r) => {
    if (r.status === 'sent') { if (r.conversationId) onSent(r.conversationId); } else setNote(L.guideNote(r.status));
  });
  const run = member.isDemo ? ask : send;
  return (
    <AdminDialog title={t('ConversationView.messageField', { name: member.displayName })} description={member.isDemo ? `${t('common:aiReplies')} ${t('FirstMessageDialog.neverShare')}` : t('FirstMessageDialog.private')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); run.run(undefined); }}>
        <label className={labelClass}>{t('FirstMessageDialog.yourMessage')}<textarea value={body} rows={4} maxLength={MESSAGE_LIMITS.body} onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        <Errors errors={run.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={run.pending || !body.trim()}>{t('common:send')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** “New message” in Messages (Joey, 2026-11-14): find a member and write to them, under the same rules as a profile's Message button. */
export function NewMessageButton({ className, variant, onOpen }: { className?: string; variant?: 'primary' | 'secondary' | 'ghost'; onOpen?: (conversationId: string) => void }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { t } = useT('collab');
  if (!viewer.member || !messageAccess(viewer).canUse) return null;
  return (
    <>
      <Button type="button" variant={variant} className={className} onClick={() => setOpen(true)}>{t('NewMessage.button')}</Button>
      {open && <NewMessageDialog onClose={() => setOpen(false)} onOpen={(id) => { setOpen(false); if (onOpen) onOpen(id); else navigate(`/messages/${id}`); }} />}
    </>
  );
}

/** The search text after a short pause, so each key press doesn't ask the server. */
function useSettled(value: string, ms = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setSettled(value), ms); return () => clearTimeout(timer); }, [value, ms]);
  return settled;
}

export function NewMessageDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (conversationId: string) => void }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  // The message_member_search switch (Joey, 2026-11-27): the To box finds every member by name or @handle (Joey,
  // 2026-11-28: everyone in the community). People who don't take messages from you are marked and can't be picked, so
  // their "Who can message me" holds. Off: the earlier search (@ suggestions, checked once a member is picked).
  const findOn = isModuleOn('message_member_search');
  const L = useCollabLabels();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<MemberCard | null>(null);
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const me = viewer.member?.id;
  const settled = useSettled(query);
  const term = findOn ? recipientQuery(settled) : query.trim();
  const { data: found = [], isFetching } = useQuery<(MemberCard & Partial<Pick<RecipientCard, 'canMessage'>>)[]>({
    queryKey: [findOn ? 'message-recipients' : 'new-message-search', term.toLowerCase(), me, version],
    queryFn: () => (findOn ? findMessageRecipients(viewer, term) : findMentionCandidates(viewer, term)),
    enabled: !picked && term.length > 0,
  });
  const results: (MemberCard & Partial<Pick<RecipientCard, 'canMessage'>>)[] = found.filter((m) => m.id !== me && (!m.isAi || (findOn && m.isDemo)) && !(m as { deletedAt?: string }).deletedAt).slice(0, 8);
  const closed = (m: (typeof results)[number]) => m.canMessage === false;
  const demo = findOn && Boolean(picked?.isDemo);
  const { data: canCheck, isLoading: checking } = useQuery({ queryKey: ['can-message', picked?.id, me, version], queryFn: () => canMessage(viewer, picked!.id), enabled: Boolean(picked) && !demo });
  const can = demo || canCheck;
  const { data: existing } = useQuery({ queryKey: ['conversation-with', picked?.id, me, version], queryFn: () => conversationWith(viewer, picked!.id), enabled: Boolean(picked) });
  const send = useAdminMutation(() => sendMessage(viewer, picked!.id, body), onOpen);
  // A demo person's replies come from an AI, through the guide chat, as with a profile's Message button.
  const ask = useAdminMutation(() => chatWithGuide(viewer, picked!.id, body), (r) => {
    if (r.status === 'sent') { if (r.conversationId) onOpen(r.conversationId); } else setNote(L.guideNote(r.status));
  });
  const run = demo ? ask : send;
  const { t } = useT('collab');
  const typed = (findOn ? recipientQuery(query) : query.trim()).length > 0;
  const waiting = findOn && typed && (isFetching || recipientQuery(query) !== term);
  const choose = (m: (typeof results)[number]) => { if (closed(m)) return; setPicked(m); setActive(0); };
  const onKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!findOn || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); const m = results[Math.min(active, results.length - 1)]; if (m) choose(m); }
  };
  return (
    <AdminDialog title={t('NewMessage.button')} description={t('NewMessage.description')} onClose={onClose}>
      {!picked ? (
        <div className="mt-5 flex flex-col gap-3">
          <label className={labelClass}>{t('NewMessage.to')}
            <input type="search" autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKeys} className={inputClass} placeholder={t('NewMessage.toPlaceholder')} autoComplete="off" spellCheck={false}
              {...(findOn ? { role: 'combobox', 'aria-expanded': results.length > 0, 'aria-controls': listId, 'aria-autocomplete': 'list' as const, ...(results.length ? { 'aria-activedescendant': `${listId}-${Math.min(active, results.length - 1)}` } : {}) } : {})} />
          </label>
          {findOn && !typed && <p className="text-sm text-muted">{t('NewMessage.findHint')}</p>}
          {typed && (results.length
            ? <ul id={listId} role={findOn ? 'listbox' : undefined} aria-label={t('common:members')} className="flex max-h-[min(22rem,50dvh)] flex-col divide-y divide-line overflow-y-auto border border-line">
                {results.map((m, i) => (
                  <li key={m.id} id={`${listId}-${i}`} role={findOn ? 'option' : undefined} aria-selected={findOn ? i === active : undefined} aria-disabled={closed(m) || undefined}>
                    <button type="button" tabIndex={findOn ? -1 : undefined} onMouseEnter={() => setActive(i)} onClick={() => choose(m)} disabled={closed(m)}
                      className={clsx('flex w-full items-center gap-3 px-3 py-2.5 text-start', closed(m) ? 'cursor-default' : 'hover:bg-surface-2', findOn && i === active && 'bg-surface-2 shadow-[inset_2px_0_0] shadow-tungsten')}>
                      <Avatar member={m} size="sm" />
                      <span className="min-w-0">
                        <span className={clsx('block truncate font-medium', closed(m) && 'opacity-70')}>{m.displayName}{showsAiTag(m) && <AiBadge />}</span>
                        <span className={clsx('block truncate text-xs text-muted', closed(m) && 'opacity-70')}><bdi dir="ltr">@{m.handle}</bdi></span>
                        {closed(m) && <span className="block text-xs text-text">{t('NewMessage.notTakingShort')}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            : waiting ? <p role="status" className="text-sm text-muted">{t('NewMessage.searching')}</p>
            : <p role="status" className="text-sm text-muted">{t('NewMessage.noMatch')}</p>)}
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (existing) onOpen(existing); else run.run(undefined); }}>
          <div className="flex items-center gap-3">
            <Avatar member={picked} size="sm" /><span className="min-w-0"><span className="block truncate font-medium">{picked.displayName}{showsAiTag(picked) && <AiBadge />}</span>{findOn && <span className="block truncate text-xs text-muted"><bdi dir="ltr">@{picked.handle}</bdi></span>}</span>
            <Button type="button" variant="ghost" className="ms-auto px-2 py-1 text-xs" onClick={() => { setPicked(null); setBody(''); setNote(''); }}>{t('NewMessage.change')}</Button>
          </div>
          {!demo && checking ? <p className="text-sm text-muted">{t('NewMessage.checking')}</p>
            : existing ? <p className="text-sm">{t('NewMessage.existing', { name: picked.displayName })}</p>
            : can ? <label className={labelClass}>{t('FirstMessageDialog.yourMessage')}<textarea value={body} rows={4} maxLength={MESSAGE_LIMITS.body} autoFocus onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
            : <p className="text-sm text-muted">{t('NewMessage.notTaking', { name: picked.displayName })}</p>}
          {demo && !existing && <p className="text-sm text-muted">{t('common:aiReplies')}</p>}
          {note && <p role="status" className="text-sm text-muted">{note}</p>}
          <Errors errors={run.errors} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
            {existing ? <Button type="submit">{t('NewMessage.open')}</Button> : can && <Button type="submit" disabled={run.pending || !body.trim()}>{t('common:send')}</Button>}
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
