import { useQuery } from '@tanstack/react-query';
import { getAdminSummary } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { canAccessAdmin } from '@/core/permissions';
import { featureModules } from '@/core/modules/registry';
import { Card, EmptyState, MockBadge, PageHeader, Pill } from '@/design-system';

export function AdminPage() {
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['admin-summary'], queryFn: getAdminSummary, enabled: canAccessAdmin(viewer) });

  if (!canAccessAdmin(viewer)) {
    return <EmptyState page title="Admins only">This area is for the community super-admin.</EmptyState>;
  }

  const stats = [
    ['Members', data?.members],
    ['Spaces', data?.spaces],
    ['Pending Lab applications', data?.pendingApplications],
    ['Lab members', data?.labMembers],
  ] as const;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow="Super-admin" title="Community dashboard" actions={<MockBadge>Full tools: milestone 6</MockBadge>}>
        Approvals, Space settings and module switches live here. Lab applications are only ever approved by hand.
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
