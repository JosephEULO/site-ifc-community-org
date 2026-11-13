import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { canMessage, conversationWith, MESSAGE_LIMITS, messageAccess, sendMessage, type MemberCard } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';

/** “Message” on a member's profile: opens your conversation, or a first message if you have none. Hidden when they don't take messages from you. */
export function MessageButton({ member }: { member: MemberCard }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const version = useSession((s) => s.storeVersion);
  const allowed = messageAccess(viewer).canUse && viewer.member?.id !== member.id;
  const { data: can } = useQuery({ queryKey: ['can-message', member.id, viewer.member?.id, version], queryFn: () => canMessage(viewer, member.id), enabled: allowed });
  const { data: existing } = useQuery({ queryKey: ['conversation-with', member.id, viewer.member?.id, version], queryFn: () => conversationWith(viewer, member.id), enabled: allowed });
  const [writing, setWriting] = useState(false);
  if (!allowed || (!can && !existing)) return null;
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => (existing ? navigate(`/messages/${existing}`) : setWriting(true))}>Message{' '}<span className="sr-only">{member.displayName}</span></Button>
      {writing && <FirstMessageDialog member={member} onClose={() => setWriting(false)} onSent={(id) => navigate(`/messages/${id}`)} />}
    </>
  );
}

function FirstMessageDialog({ member, onClose, onSent }: { member: MemberCard; onClose: () => void; onSent: (conversationId: string) => void }) {
  const { viewer } = useViewer();
  const [body, setBody] = useState('');
  const send = useAdminMutation(() => sendMessage(viewer, member.id, body), onSent);
  return (
    <AdminDialog title={`Message ${member.displayName}`} description="Only the two of you see this conversation. Never share passwords or card numbers." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>Your message<textarea value={body} rows={4} maxLength={MESSAGE_LIMITS.body} onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={send.pending || !body.trim()}>Send</Button></div>
      </form>
    </AdminDialog>
  );
}
