import { useQuery } from '@tanstack/react-query';
import { WhereMembersAre } from '../location/WhereMembersAre';
import clsx from 'clsx';
import { useSearchParams } from 'react-router';
import { getAdminSummary } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canAccessAdmin } from '@/core/permissions';
import { Card, EmptyState, PageHeader } from '@/design-system';
import { AuditPanel } from './AuditPanel';
import { ModulesPanel } from './ModulesPanel';
import { ReviewQueue } from './ReviewQueue';
import { RolesPanel } from './RolesPanel';
import { SpacesPanel } from './SpacesPanel';
import { EventsPanel } from './EventsPanel';
import { MembersPanel } from './MembersPanel';
import { BillingPanel } from './BillingPanel';
import { TrashPanel } from './TrashPanel';
import { HealthPanel } from './HealthPanel';
import { SupportInboxPanel } from '@/features/support/SupportInbox';
import { GuidePanel } from './GuidePanel';
import { GuidesPanel } from './GuidesPanel';
import { LivePanel } from './LivePanel';
import { ApiKeysPanel } from './ApiKeysPanel';
import { NewsletterPanel } from '@/features/outreach/NewsletterPanel';

const sections = [
  { id: 'overview', label: 'Overview' },
  { id: 'modules', label: 'Modules' },
  { id: 'members', label: 'Members' },
  { id: 'billing', label: 'Billing' },
  { id: 'spaces', label: 'Spaces' },
  { id: 'events', label: 'Events' },
  { id: 'roles', label: 'Roles' },
  { id: 'audit', label: 'Audit Log' },
  { id: 'trash', label: 'Trash' },
  { id: 'health', label: 'Health' },
  { id: 'support', label: 'Support' },
  { id: 'guide', label: 'AI guide' },
  { id: 'guides', label: 'Guides' },
  { id: 'live', label: 'Live' },
  { id: 'outreach', label: 'Newsletter & push' },
  { id: 'keys', label: 'API keys' },
] as const;
type SectionId = (typeof sections)[number]['id'];

function Overview() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-summary', account.id, version], queryFn: () => getAdminSummary(viewer) });
  const stats = [
    ['Pending Lab applications', data?.pendingApplications],
    ['Lab members', data?.labMembers],
    ['Members', data?.members],
    ['Spaces', data?.spaces],
  ] as const;
  return (
    <div className="flex flex-col gap-10">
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
      <WhereMembersAre />
      <ReviewQueue />
      <AuditPanel limit={6} compact />
    </div>
  );
}

export function AdminPage() {
  const { viewer } = useViewer();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const current: SectionId = sections.some((s) => s.id === requested) ? (requested as SectionId) : 'overview';

  if (!canAccessAdmin(viewer)) {
    return <EmptyState page title="Admins only">This area is for the community super-admin.</EmptyState>;
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow="Super-admin" title="Community Dashboard">
        Lab approvals, members, billing, Spaces, events, module switches, the role list, the trash, site health, support, the AI guides, Live, the newsletter and API keys. Every change is logged, and switching something off never deletes it.
      </PageHeader>
      <nav aria-label="Admin sections" className="no-scrollbar -mt-2 flex gap-x-1 overflow-x-auto border-b border-line sm:flex-wrap sm:overflow-visible">
        {sections.map((s) => (
          <button key={s.id} type="button" aria-current={current === s.id ? 'page' : undefined}
            onClick={() => setParams(s.id === 'overview' ? {} : { tab: s.id })}
            className={clsx('label-caps -mb-px shrink-0 border-b-2 px-4 py-3 transition', current === s.id ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text')}>
            {s.label}
          </button>
        ))}
      </nav>
      {current === 'overview' && <Overview />}
      {current === 'modules' && <ModulesPanel />}
      {current === 'members' && <MembersPanel />}
      {current === 'billing' && <BillingPanel />}
      {current === 'spaces' && <SpacesPanel />}
      {current === 'events' && <EventsPanel />}
      {current === 'roles' && <RolesPanel />}
      {current === 'audit' && <AuditPanel />}
      {current === 'trash' && <TrashPanel />}
      {current === 'health' && <HealthPanel />}
      {current === 'support' && <SupportInboxPanel />}
      {current === 'guide' && <GuidePanel />}
      {current === 'guides' && <GuidesPanel />}
      {current === 'live' && <LivePanel />}
      {current === 'outreach' && <NewsletterPanel />}
      {current === 'keys' && <ApiKeysPanel />}
    </div>
  );
}
