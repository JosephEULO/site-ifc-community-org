import { useQuery } from '@tanstack/react-query';
import { WhereMembersAre } from '../location/WhereMembersAre';
import clsx from 'clsx';
import { useSearchParams } from 'react-router';
import { getAdminSummary, isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canAccessAdmin, isSuperAdmin } from '@/core/permissions';
import { Card, EmptyState, PageHeader } from '@/design-system';
import { AuditPanel } from './AuditPanel';
import { OverviewV2 } from './OverviewV2';
import { adminStore } from '@/core/api/adminStore';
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
import { FrontSitePanel } from './FrontSitePanel';
import { ChaptersPanel } from './ChaptersPanel';
import { NewsletterPanel } from '@/features/outreach/NewsletterPanel';
import { RoleColorsPanel } from '@/features/networking/RoleColorsPanel';
import { EventNetworkingPanel } from '@/features/networking/EventNetworkingPanel';
import { EngagementPanel } from '@/features/engagement/EngagementPanel';
import { CrewApprovalsPanel } from '@/features/crews/CrewApprovalsPanel';
import { WelcomeFunnelPanel } from '@/features/welcome/WelcomeFunnelPanel';
import { BuilderAdminPanel } from '@/features/builder/BuilderAdminPanel';
import { HibernationAdminPanel } from '@/features/hibernation/HibernationAdminPanel';
import { ModerationGuidelinesPanel } from './members/ModerationGuidelinesPanel';
import { useT } from '@/core/i18n';

const sections = [
  { id: 'overview' },
  { id: 'modules' },
  { id: 'members' },
  { id: 'billing' },
  { id: 'spaces' },
  { id: 'events' },
  { id: 'roles' },
  { id: 'audit' },
  { id: 'trash' },
  { id: 'health' },
  { id: 'support' },
  { id: 'guide' },
  { id: 'guides' },
  { id: 'live' },
  { id: 'outreach' },
  // Super Admin only even if Admin is ever opened to Moderators (Joey: "Admin panel should only be available to super Admins").
  { id: 'frontsite', superAdminOnly: true },
  // Event Networking plan, phase 1 (Joey, Nov 20): role colors and the backstage pass printer.
  { id: 'rolecolors', superAdminOnly: true },
  { id: 'networking', superAdminOnly: true },
  // Engagement Tracker (Joey, Nov 30): event check-ins and card shares. Shown only while its switch is on.
  { id: 'engagement', superAdminOnly: true, module: 'engagement_tracker' },
  // Chapters (Joey, Nov 18): setting chapters up and picking coordinators is the Super Admin's.
  { id: 'chapters', superAdminOnly: true },
  // Independent Crews (Joey, Dec 2, 2026: "With my approval"): crews to approve, decline, archive and bring back.
  { id: 'crews', superAdminOnly: true },
  // Welcome flow (owner, Dec 2026): counts only, how far members have come through the welcome steps. Shown only while
  // code_of_conduct is on (its funnel reads the agreements, which the data service answers only then).
  { id: 'welcome', superAdminOnly: true, module: 'code_of_conduct' },
  // Beta Builder points (owner, Dec 2026): the leaderboard, adjustments and free-time approvals. Shown only while its switch is on.
  { id: 'builders', superAdminOnly: true, module: 'beta_builder_scorecard' },
  // Account hibernation (owner, Dec 2026): counts, and exempt or wake a member. Shown only while its switch is on.
  { id: 'hibernation', superAdminOnly: true, module: 'account_hibernation' },
  // Member actions (MEM-001): the Moderation Guidelines, and what waits for a person. Shown only while its switch is on.
  { id: 'moderation', superAdminOnly: true, module: 'member_actions' },
  { id: 'keys' },
] as const;
type SectionId = (typeof sections)[number]['id'];

function Overview() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-summary', account.id, version], queryFn: () => getAdminSummary(viewer) });
  const stats = [
    ['pendingApplications', data?.pendingApplications],
    ['labMembers', data?.labMembers],
    ['members', data?.members],
    ['spaces', data?.spaces],
  ] as const;
  return (
    <div className="flex flex-col gap-10">
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(([label, value]) => (
          <li key={label}>
            <Card className="p-5">
              <p className="break-words text-xs uppercase tracking-wider text-muted">{t(`Overview.${label}`)}</p>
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
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const shown = sections.filter((s) => (!('superAdminOnly' in s) || isSuperAdmin(viewer)) && (!('module' in s) || isModuleOn(s.module)));
  const current: SectionId = shown.some((s) => s.id === requested) ? (requested as SectionId) : 'overview';
  // New Overview look (Joey, Nov 27): behind the admin_overview_look switch, or /admin?look=new for a Super Admin to try it first.
  useSession((s) => s.storeVersion);
  const newOverview = adminStore.isModuleOn('admin_overview_look') || (params.get('look') === 'new' && isSuperAdmin(viewer));

  if (!canAccessAdmin(viewer)) {
    return <EmptyState page title={t('AdminPage.adminsOnly')}>{t('AdminPage.adminsOnlyBody')}</EmptyState>;
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={t('AdminPage.eyebrow')} title={t('AdminPage.title')}>
        {t('AdminPage.intro')}
      </PageHeader>
      <nav aria-label={t('AdminPage.sectionsNav')} className="ifc-chip-row no-scrollbar -mt-2 flex gap-x-1 overflow-x-auto border-b border-line sm:flex-wrap sm:overflow-visible">
        {shown.map((s) => (
          <button key={s.id} type="button" aria-current={current === s.id ? 'page' : undefined}
            onClick={() => setParams(s.id === 'overview' ? {} : { tab: s.id })}
            className={clsx('label-caps -mb-px shrink-0 border-b-2 px-4 py-3 transition', current === s.id ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text')}>
            {t(`AdminPage.sections.${s.id}`)}
          </button>
        ))}
      </nav>
      {current === 'overview' && (newOverview ? <OverviewV2 /> : <Overview />)}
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
      {current === 'frontsite' && <FrontSitePanel />}
      {current === 'rolecolors' && <RoleColorsPanel />}
      {current === 'networking' && <EventNetworkingPanel />}
      {current === 'engagement' && <EngagementPanel />}
      {current === 'chapters' && <ChaptersPanel />}
      {current === 'crews' && <CrewApprovalsPanel />}
      {current === 'welcome' && <WelcomeFunnelPanel />}
      {current === 'builders' && <BuilderAdminPanel />}
      {current === 'hibernation' && <HibernationAdminPanel />}
      {current === 'moderation' && <ModerationGuidelinesPanel />}
      {current === 'keys' && <ApiKeysPanel />}
    </div>
  );
}
