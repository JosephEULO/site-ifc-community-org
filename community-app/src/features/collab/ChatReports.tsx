import { useQuery } from '@tanstack/react-query';
import { chatReportQueue, resolveChatReport, type ChatReportItem } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { canModerate } from '@/core/permissions';
import { Button, Card, Pill } from '@/design-system';
import { Errors } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MessageClip } from '@/features/messenger/MessageClip';
import { MemberChip } from './shared';
import { useT } from '@/core/i18n';
import { useCollabLabels } from './labels';

/**
 * Reported chat messages (milestone 9), for community moderators. Moderators see only the reported
 * message itself, as it was when reported, never the rest of a private conversation.
 */
export function ChatReports() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const mod = canModerate(viewer);
  const { t } = useT('collab');
  const { data } = useQuery({ queryKey: ['chat-reports', viewer.member?.id, version], queryFn: () => chatReportQueue(viewer), enabled: mod });
  if (!mod) return null;
  return (
    <section aria-labelledby="chat-reports-title" className="flex flex-col gap-3">
      <h2 id="chat-reports-title" className="font-display text-2xl">{t('ChatReports.title')}</h2>
      <p className="text-sm text-muted">{t('ChatReports.intro')}</p>
      {!data?.length ? <p className="text-sm text-muted">{t('ChatReports.none')}</p> : (
        <ul className="flex flex-col gap-3">{data.map((item) => <ChatReportCard key={`${item.loungeMessageId}:${item.directMessageId}`} item={item} />)}</ul>
      )}
    </section>
  );
}

function ChatReportCard({ item }: { item: ChatReportItem }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const resolve = useAdminMutation((action: 'hide' | 'dismiss') => resolveChatReport(viewer, item, action));
  const reasons = [...new Set(item.reports.map((r) => r.reason))];
  return (
    <Card as="li" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Pill>{item.where === 'lounge' ? t('ChatReports.lounge') : t('ChatReports.direct')}</Pill>
        <span>{t('ChatReports.count', { count: item.reports.length, ago: timeAgo(item.reports[0]!.createdAt) })}</span>
      </div>
      {item.author ? <MemberChip member={item.author} /> : <p className="text-sm text-muted">{t('ChatReports.deleted')}</p>}
      {item.clip ? <MessageClip clip={item.clip} from={item.author?.displayName ?? t('ChatReports.deleted')} /> : <blockquote className="whitespace-pre-line border-s-2 border-line ps-3 text-sm">{item.body}</blockquote>}
      <p className="text-sm"><span className="text-muted">{t('ChatReports.reasons')}</span>{reasons.map(L.reportReason).join(', ')}</p>
      {item.reports.filter((r) => r.note.trim()).map((r) => <p key={r.id} className="text-sm text-muted">“{r.note}”</p>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => resolve.run('hide')} disabled={resolve.pending}>{t('ChatReports.hide')}</Button>
        <Button type="button" variant="ghost" onClick={() => resolve.run('dismiss')} disabled={resolve.pending}>{t('ChatReports.dismiss')}</Button>
      </div>
      <Errors errors={resolve.errors} />
    </Card>
  );
}
