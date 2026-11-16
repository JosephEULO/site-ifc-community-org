import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { canMessage, conversationWith, MESSAGE_LIMITS, messageAccess, sendMessage, type MemberCard } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { findMentionCandidates } from '@/core/api';
import { Avatar, Button } from '@/design-system';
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
export function NewMessageButton({ className }: { className?: string }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { t } = useT('collab');
  if (!viewer.member || !messageAccess(viewer).canUse) return null;
  return (
    <>
      <Button type="button" className={className} onClick={() => setOpen(true)}>{t('NewMessage.button')}</Button>
      {open && <NewMessageDialog onClose={() => setOpen(false)} onOpen={(id) => { setOpen(false); navigate(`/messages/${id}`); }} />}
    </>
  );
}

function NewMessageDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (conversationId: string) => void }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<MemberCard | null>(null);
  const [body, setBody] = useState('');
  const me = viewer.member?.id;
  const { data: found = [] } = useQuery({
    queryKey: ['new-message-search', query.trim().toLowerCase(), me, version],
    queryFn: () => findMentionCandidates(viewer, query.trim()),
    enabled: !picked && query.trim().length > 0,
  });
  const results = found.filter((m) => m.id !== me && !m.isAi && !m.deletedAt).slice(0, 8);
  const { data: can, isLoading: checking } = useQuery({ queryKey: ['can-message', picked?.id, me, version], queryFn: () => canMessage(viewer, picked!.id), enabled: Boolean(picked) });
  const { data: existing } = useQuery({ queryKey: ['conversation-with', picked?.id, me, version], queryFn: () => conversationWith(viewer, picked!.id), enabled: Boolean(picked) });
  const send = useAdminMutation(() => sendMessage(viewer, picked!.id, body), onOpen);
  const { t } = useT('collab');
  return (
    <AdminDialog title={t('NewMessage.button')} description={t('NewMessage.description')} onClose={onClose}>
      {!picked ? (
        <div className="mt-5 flex flex-col gap-3">
          <label className={labelClass}>{t('NewMessage.to')}<input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} className={inputClass} placeholder={t('NewMessage.toPlaceholder')} /></label>
          {query.trim() && (results.length
            ? <ul aria-label={t('common:members')} className="flex flex-col divide-y divide-line border border-line">
                {results.map((m) => (
                  <li key={m.id}><button type="button" onClick={() => setPicked(m)} className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-2"><Avatar member={m} size="sm" /><span className="min-w-0"><span className="block truncate font-medium">{m.displayName}</span><span className="block truncate text-xs text-muted">@{m.handle}</span></span></button></li>
                ))}
              </ul>
            : <p className="text-sm text-muted">{t('NewMessage.noMatch')}</p>)}
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (existing) onOpen(existing); else send.run(undefined); }}>
          <div className="flex items-center gap-3">
            <Avatar member={picked} size="sm" /><span className="font-medium">{picked.displayName}</span>
            <Button type="button" variant="ghost" className="ms-auto px-2 py-1 text-xs" onClick={() => { setPicked(null); setBody(''); }}>{t('NewMessage.change')}</Button>
          </div>
          {checking ? <p className="text-sm text-muted">{t('NewMessage.checking')}</p>
            : existing ? <p className="text-sm">{t('NewMessage.existing', { name: picked.displayName })}</p>
            : can ? <label className={labelClass}>{t('FirstMessageDialog.yourMessage')}<textarea value={body} rows={4} maxLength={MESSAGE_LIMITS.body} autoFocus onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
            : <p className="text-sm text-muted">{t('NewMessage.notTaking', { name: picked.displayName })}</p>}
          <Errors errors={send.errors} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
            {existing ? <Button type="submit">{t('NewMessage.open')}</Button> : can && <Button type="submit" disabled={send.pending || !body.trim()}>{t('common:send')}</Button>}
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
