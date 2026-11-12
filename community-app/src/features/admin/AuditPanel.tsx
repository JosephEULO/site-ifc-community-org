import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { getAuditLog, type AuditRow } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { Card, Skeleton } from '@/design-system';

const areas: { id: AuditRow['area'] | 'all'; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'lab', label: 'Lab applications' },
  { id: 'module', label: 'Modules' },
  { id: 'space', label: 'Spaces' },
  { id: 'role', label: 'Roles' },
  { id: 'event', label: 'Events' },
  { id: 'project', label: 'Projects & Challenges' },
  { id: 'member', label: 'Members' },
  { id: 'content', label: 'Posts and reports' },
  { id: 'invite', label: 'Invite links' },
  { id: 'site', label: 'Site banners' },
];

/** One log for approvals and every settings change, newest first. */
export function AuditPanel({ limit, compact = false }: { limit?: number; compact?: boolean }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [area, setArea] = useState<(typeof areas)[number]['id']>('all');
  const { data } = useQuery({ queryKey: ['audit', account.id, version], queryFn: () => getAuditLog(viewer), placeholderData: keepPreviousData });
  if (!data) return <Skeleton className="h-40" />;
  const rows = data.filter((r) => area === 'all' || r.area === area).slice(0, limit);

  return (
    <Card as="section" className="p-6">
      <h2 className="font-display text-3xl">{compact ? 'Recent activity' : 'Audit Log'}</h2>
      <p className="mt-1 text-sm text-muted">Every Lab decision, settings change and admin edit to a member's post, with who made it and when. Entries can't be edited or deleted.</p>
      {!compact && (
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter the log">
          {areas.map((a) => (
            <button key={a.id} type="button" aria-pressed={area === a.id} onClick={() => setArea(a.id)}
              className={clsx('label-caps border px-3 py-2 transition', area === a.id ? 'border-tungsten bg-surface-2 text-text' : 'border-line text-muted hover:text-tungsten')}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted">Nothing logged here yet.</p> : (
        <ol className="mt-4 divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-4">
              <time dateTime={r.at} className="w-28 shrink-0 text-xs text-muted">{timeAgo(r.at)}</time>
              <span>
                <span className="font-medium">{r.summary}</span>
                <span className="text-muted"> · {r.actor?.displayName ?? 'unknown'}</span>
                {r.detail && <span className="mt-0.5 block text-xs text-text/75">{r.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
