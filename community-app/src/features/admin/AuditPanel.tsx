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
  { id: 'trash', label: 'Trash' },
  { id: 'support', label: 'Support' },
  { id: 'operations', label: 'Upkeep and settings' },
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
                {!compact && <BeforeAfter before={r.before} after={r.after} />}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const FIELD_WORDS: Record<string, string> = {
  startsAt: 'date and time', spaceId: 'Space', moderatorIds: 'moderators', lookingFor: 'looking for', displayName: 'name', starts_at: 'date and time',
  space_id: 'Space', looking_for: 'looking for', display_name: 'name', trashed_at: 'in the trash since',
};
const fieldWord = (k: string) => FIELD_WORDS[k] ?? k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return 'empty';
  const text = typeof v === 'string' ? v : Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : JSON.stringify(v);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/** The old and new values of an admin edit, one line per field, behind a toggle. */
function BeforeAfter({ before, after }: { before?: Record<string, unknown> | null; after?: Record<string, unknown> | null }) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  if (!keys.length) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-tungsten">Before and after</summary>
      <dl className="mt-1 grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
        {keys.map((k) => (
          <div key={k} className="contents">
            <dt className="text-muted">{fieldWord(k)}</dt>
            <dd><span className="line-through decoration-text/40">{show(before?.[k])}</span> <span aria-hidden>→</span><span className="sr-only">changed to</span> {show(after?.[k])}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
