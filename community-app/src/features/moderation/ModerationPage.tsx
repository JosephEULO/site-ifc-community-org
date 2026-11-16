import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getModerationQueue, resolveReport } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { reportReasonLabel } from '@/core/moderation/reports';
import type { ModerationItem } from '@/core/types';
import { Avatar, Button, Card, EmptyState, PageHeader, Pill, RoleLine, Skeleton, memberHref } from '@/design-system';
import { inputClass } from '@/features/admin/AdminDialog';
import { RichText } from '@/features/richtext';
import { ChatReports } from '@/features/collab/ChatReports';
import { ProjectReports } from './ProjectReports';

/**
 * The moderation queue (milestone 3). Community moderators and Super Admins see every open report;
 * a Space's moderators see the reports in the Spaces they moderate (Joey, option B). Each reported post
 * or comment shows once, with every reason; one decision closes all its reports, tells each reporter
 * the outcome and goes in the audit log. Hiding is the usual soft hide: it can be restored.
 */
export function ModerationPage() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['moderation-queue', account.id, version], queryFn: () => getModerationQueue(viewer) });

  if (isLoading) return <Skeleton className="h-64" />;
  if (data === null || data === undefined) {
    return (
      <EmptyState page title="Moderators only">
        The moderation queue is for community moderators, Space moderators and Super Admins.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Community care" title="Moderation queue">
        Reported posts and comments{viewer.member?.platformRole === 'member' ? ' in the Spaces you moderate' : ''}, oldest first. Reporters aren’t named. Every decision goes in the audit log.
      </PageHeader>
      <h2 className="sr-only">Open reports</h2>
      {data.length === 0
        ? <EmptyState title="Nothing to review">No open reports right now.</EmptyState>
        : <ul className="flex flex-col gap-4">{data.map((item) => <QueueItem key={`${item.postId}/${item.commentId ?? ''}`} item={item} />)}</ul>}
      <ProjectReports />
      <ChatReports />
    </div>
  );
}

function QueueItem({ item }: { item: ModerationItem }) {
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const bump = useSession((s) => s.bumpStore);
  const noteId = useId();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const what = item.commentId ? 'comment' : 'post';
  const reasons = Object.entries(item.reports.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {}));
  const notes = item.reports.filter((r) => r.note.trim());

  const decide = async (action: 'dismiss' | 'hide') => {
    setBusy(true);
    const result = await resolveReport(viewer, item.reportId, action, note);
    setBusy(false);
    if (!result.ok) return setError(result.errors[0] ?? 'Something went wrong.');
    queryClient.invalidateQueries({ queryKey: ['moderation-queue'] });
    queryClient.invalidateQueries({ queryKey: ['feed'] });
    bump();
  };

  return (
    <Card as="li" className="flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Pill tone="tungsten">{item.reports.length} {item.reports.length === 1 ? 'report' : 'reports'}</Pill>
        <span>Reported {what}</span>
        {item.space && <>·<Link to={item.space.slug === 'lab' ? '/lab' : `/spaces/${item.space.slug}`} className="hover:text-text">{item.space.name}</Link></>}
        ·<span>first reported {timeAgo(item.firstReportedAt)}</span>
        {item.hidden && <Pill>Already hidden</Pill>}
      </div>
      <div className="flex items-start gap-3">
        <Avatar member={item.author} size="sm" to={memberHref(item.author)} />
        <div className="min-w-0 flex-1">
          <p className="text-sm"><Link to={`/members/${item.author.handle}`} className="font-medium hover:underline">{item.author.displayName}</Link> <span className="text-xs text-muted">· {timeAgo(item.createdAt)}</span></p>
          <RoleLine roles={item.author.roles} size="sm" />
          {item.body ? <RichText text={item.body} size="sm" embeds={false} className="mt-2 border-l-2 border-line pl-3 text-text/90" /> : null}
          {item.hasMedia && <p className="mt-1 text-xs text-muted">The post also has a picture or video.</p>}
          <Link to={`/posts/${item.postId}`} className="mt-2 inline-block text-xs text-tungsten hover:underline">Open the {item.commentId ? 'post this comment is on' : 'post'}</Link>
        </div>
      </div>
      <div>
        <h3 className="label-caps text-tungsten">Reasons</h3>
        <ul className="mt-1 flex flex-wrap gap-2 text-sm">
          {reasons.map(([reason, count]) => <li key={reason} className="border border-line px-2 py-1">{reportReasonLabel(reason)}{count > 1 ? ` ×${count}` : ''}</li>)}
        </ul>
        {notes.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-sm text-text/85">
            {notes.map((r) => <li key={r.id}>“{r.note}”</li>)}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Note for the audit log (optional)</label>
        <input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={inputClass} />
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="danger" disabled={busy} onClick={() => decide('hide')}>{item.hidden ? `Keep the ${what} hidden` : `Hide ${what}`}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => decide('dismiss')}>Dismiss</Button>
      </div>
    </Card>
  );
}
