import { useQuery } from '@tanstack/react-query';
import { getAdminSummary, getDecisionLog } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { canAccessAdmin } from '@/core/permissions';
import { featureModules } from '@/core/modules/registry';
import { Card, EmptyState, MockBadge, PageHeader, Pill } from '@/design-system';
import { ReviewQueue, actionLabel } from './ReviewQueue';

function DecisionLog() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['decision-log', account.id, version], queryFn: () => getDecisionLog(viewer) });
  const entries = (data ?? []).slice(0, 8);
  return (
    <Card as="section" className="p-6">
      <h2 className="font-display text-3xl">Decision log</h2>
      <p className="mt-1 text-sm text-muted">Every application event, newest first. Kept for the audit trail.</p>
      {entries.length === 0 ? <p className="mt-4 text-sm text-muted">No activity yet.</p> : (
        <ol className="mt-4 divide-y divide-line text-sm">
          {entries.map((e, i) => (
            <li key={`${e.applicationId}-${i}`} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
              <time dateTime={e.at} className="w-28 shrink-0 text-xs text-muted">{timeAgo(e.at)}</time>
              <span><span className="font-medium">{e.applicant.displayName}</span>: {actionLabel[e.action].toLowerCase()}
                {e.actor && e.actor.id !== e.applicant.id && <span className="text-muted"> by {e.actor.displayName}</span>}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function AdminPage() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const allowed = canAccessAdmin(viewer);
  const { data } = useQuery({ queryKey: ['admin-summary', account.id, version], queryFn: () => getAdminSummary(viewer), enabled: allowed });

  if (!allowed) {
    return <EmptyState page title="Admins only">This area is for the community super-admin.</EmptyState>;
  }

  const stats = [
    ['Pending Lab applications', data?.pendingApplications],
    ['Lab members', data?.labMembers],
    ['Members', data?.members],
    ['Spaces', data?.spaces],
  ] as const;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader eyebrow="Super-admin" title="Community dashboard" actions={<MockBadge>More tools: milestone 6</MockBadge>}>
        Lab applications are only ever approved by hand, here. Space settings and module switches come in milestone 6.
      </PageHeader>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(([label, value]) => (
          <li key={label}>
            <Card className="p-5">
              <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
              <p className="mt-2 font-display text-4xl tabular-nums">{value ?? '–'}</p>
            </Card>
          </li>
        ))}
      </ul>
      <ReviewQueue />
      <DecisionLog />
      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">Modules</h2>
        <p className="mt-1 text-sm text-muted">Turning a module off will hide it without deleting its data. Switches become active in milestone 6.</p>
        <ul className="mt-4 divide-y divide-line">
          {featureModules.map((m) => (
            <li key={m.id} className="flex items-center justify-between py-3 text-sm">
              <span>{m.label}</span>
              <Pill tone={m.status === 'coming-soon' ? 'neutral' : 'tungsten'}>{m.status === 'coming-soon' ? 'Phase 2' : 'On'}</Pill>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
