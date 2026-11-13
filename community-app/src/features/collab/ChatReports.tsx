import { useQuery } from '@tanstack/react-query';
import { chatReportQueue, resolveChatReport, type ChatReportItem } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { reportReasonLabel } from '@/core/moderation/reports';
import { canModerate } from '@/core/permissions';
import { Button, Card, Pill } from '@/design-system';
import { Errors } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MemberChip } from './shared';

/**
 * Reported chat messages (milestone 9), for community moderators. Moderators see only the reported
 * message itself, as it was when reported, never the rest of a private conversation.
 */
export function ChatReports() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const mod = canModerate(viewer);
  const { data } = useQuery({ queryKey: ['chat-reports', viewer.member?.id, version], queryFn: () => chatReportQueue(viewer), enabled: mod });
  if (!mod) return null;
  return (
    <section aria-labelledby="chat-reports-title" className="flex flex-col gap-3">
      <h2 id="chat-reports-title" className="font-display text-2xl">Reported chat messages</h2>
      <p className="text-sm text-muted">From the Lounge and direct messages. You see only the message that was reported, never the rest of a private conversation.</p>
      {!data?.length ? <p className="text-sm text-muted">No reported chat messages.</p> : (
        <ul className="flex flex-col gap-3">{data.map((item) => <ChatReportCard key={`${item.loungeMessageId}:${item.directMessageId}`} item={item} />)}</ul>
      )}
    </section>
  );
}

function ChatReportCard({ item }: { item: ChatReportItem }) {
  const { viewer } = useViewer();
  const resolve = useAdminMutation((action: 'hide' | 'dismiss') => resolveChatReport(viewer, item, action));
  const reasons = [...new Set(item.reports.map((r) => r.reason))];
  return (
    <Card as="li" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Pill>{item.where === 'lounge' ? 'Lounge' : 'Direct message'}</Pill>
        <span>{item.reports.length} {item.reports.length === 1 ? 'report' : 'reports'}, first {timeAgo(item.reports[0]!.createdAt)}</span>
      </div>
      {item.author ? <MemberChip member={item.author} /> : <p className="text-sm text-muted">Deleted member</p>}
      <blockquote className="whitespace-pre-line border-l-2 border-line pl-3 text-sm">{item.body}</blockquote>
      <p className="text-sm"><span className="text-muted">Reasons: </span>{reasons.map(reportReasonLabel).join(', ')}</p>
      {item.reports.filter((r) => r.note.trim()).map((r) => <p key={r.id} className="text-sm text-muted">“{r.note}”</p>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => resolve.run('hide')} disabled={resolve.pending}>Hide the message</Button>
        <Button type="button" variant="ghost" onClick={() => resolve.run('dismiss')} disabled={resolve.pending}>Dismiss</Button>
      </div>
      <Errors errors={resolve.errors} />
    </Card>
  );
}
