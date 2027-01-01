import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getFeed } from '@/core/api';
import { COLLAB_IS_DEMO, listCastingCalls, listJobs } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, showsAiTag, EmptyState, Icon, MockBadge, Reveal, Skeleton } from '@/design-system';
import { PostCard } from '@/features/feed/PostCard';
import { OnboardingPrompt } from '@/features/onboarding/OnboardingPrompt';
import { Pill, StudioCard, StudioTabs, smallOutline } from '../kit';
import { HomeComposer } from './HomeComposer';
import { useHomeModules } from './useHomeModules';
import { OlderPosts } from '@/features/feed/OlderPosts';
import { term } from '../terms';
import { useT } from '@/core/i18n';

type TabId = 'community' | 'projects' | 'opportunities';

/** Open casting calls and jobs together, newest first: the Opportunities tab. */
function Opportunities() {
  const { viewer } = useViewer();
  const modules = useHomeModules();
  const version = useSession((s) => s.storeVersion);
  const me = viewer.member?.id;
  const { t } = useT('studio');
  const casting = useQuery({ queryKey: ['casting', me, version, 'home'], queryFn: () => listCastingCalls(viewer), enabled: modules.has('casting') });
  const jobs = useQuery({ queryKey: ['jobs', me, version, 'home'], queryFn: () => listJobs(viewer), enabled: modules.has('jobs') });
  if ((modules.has('casting') && casting.isLoading) || (modules.has('jobs') && jobs.isLoading)) return <Skeleton className="h-40" />;
  const items = [
    ...(modules.has('casting') ? casting.data ?? [] : []).filter((c) => c.status === 'open').map((c) => ({
      key: `c-${c.id}`, to: `/casting/${c.id}`, kind: 'casting' as const, title: c.roleName, detail: [c.title, c.paid ? c.pay : term('unpaid'), c.remote ? term('remote') : c.location].filter(Boolean).join(' · '), when: c.createdAt, by: c.postedBy,
    })),
    ...(modules.has('jobs') ? jobs.data ?? [] : []).filter((j) => j.status === 'open').map((j) => ({
      key: `j-${j.id}`, to: `/jobs/${j.id}`, kind: j.kind === 'crew_call' ? 'crew' as const : 'gig' as const, title: j.title, detail: [j.department, j.rate, j.remote ? term('remote') : j.location].filter(Boolean).join(' · '), when: j.createdAt, by: j.postedBy,
    })),
  ].sort((a, b) => b.when.localeCompare(a.when));
  return (
    <div className="flex flex-col gap-3">
      {COLLAB_IS_DEMO && <MockBadge className="self-start">{t('Feed.sample')}</MockBadge>}
      {items.length === 0 ? (
        <EmptyState title={t('Feed.noOpps')}>{t('Feed.noOppsBody')}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((i) => (
            <li key={i.key}>
              <StudioCard as="div" className="flex items-center gap-4 p-4 transition hover:border-tungsten/60">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-surface-2 text-tungsten"><Icon name={i.kind === 'casting' ? 'casting' : 'jobs'} className="size-5" /></span>
                <span className="min-w-0 flex-1">
                  <Pill tone={i.kind === 'casting' ? 'violet' : 'gold'}>{t(i.kind === 'casting' ? 'Feed.castingCall' : i.kind === 'crew' ? 'Feed.crewCall' : 'Feed.gig')}</Pill>
                  <Link to={i.to} className="mt-1 block font-medium hover:text-tungsten">{i.title}</Link>
                  <span className="block break-words text-sm text-muted">{i.detail}</span>
                  {i.by && <span className="block text-xs text-muted">{t('Feed.postedBy', { name: i.by.displayName })}{showsAiTag(i.by) && <AiBadge />}</span>}
                </span>
              </StudioCard>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {modules.has('casting') && <Link to="/casting" className={smallOutline}>{t('Feed.allCasting')}</Link>}
        {modules.has('jobs') && <Link to="/jobs" className={smallOutline}>{t('Feed.jobBoard')}</Link>}
      </div>
    </div>
  );
}

/**
 * The feed column: setup reminder, the post box, and the feed tabs. Community Feed is the usual feed; Projects shows
 * project updates from it; Opportunities shows open casting calls and jobs. A tab only shows when its module is on
 * for this viewer. (No "Following" tab: the app has no follows yet.)
 */
export function HomeFeed({ onCompose }: { onCompose: () => void }) {
  const { viewer, account } = useViewer();
  const modules = useHomeModules();
  const { t } = useT('studio');
  const { data, isLoading } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer) });
  const tabs: { id: TabId; label: string }[] = [
    { id: 'community', label: t('Feed.tabCommunity') },
    ...(modules.has('projects') ? [{ id: 'projects' as const, label: t('Feed.tabProjects') }] : []),
    ...(modules.has('casting') || modules.has('jobs') ? [{ id: 'opportunities' as const, label: t('Feed.tabOpportunities') }] : []),
  ];
  const [chosen, setChosen] = useState<TabId>('community');
  const tab = tabs.some((x) => x.id === chosen) ? chosen : 'community';
  const shown = tab === 'projects' ? (data ?? []).filter((i) => i.post.media?.kind === 'project') : data ?? [];

  return (
    <section aria-labelledby="home-feed-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="home-feed-heading" className="sr-only">{t('Feed.heading')}</h2>
      <OnboardingPrompt />
      <HomeComposer onOpen={onCompose} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <StudioTabs tabs={tabs} current={tab} onChange={setChosen} label={t('Feed.label')} className="min-w-0 flex-1" />
        {!viewer.member && <span className="shrink-0 pb-3 text-xs text-muted">{t('Feed.public')}</span>}
      </div>
      <div role="tabpanel" aria-label={tabs.find((x) => x.id === tab)?.label} className="flex flex-col gap-4">
        {tab === 'opportunities' ? <Opportunities /> : (
          <>
            {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
            {!isLoading && shown.length === 0 && (
              tab === 'projects'
                ? <EmptyState title={t('Feed.noProjectUpdates')} action={<Link to="/projects" className={smallOutline}>{t('Feed.browseProjects')}</Link>}>{t('Feed.noProjectUpdatesBody')}</EmptyState>
                : <EmptyState title={t('Feed.nothing')}>{t('Feed.nothingBody')}</EmptyState>
            )}
            {shown.map((item, i) => (
              <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
            ))}
            {tab === 'community' && data && <OlderPosts key={data?.at(-1)?.post.id ?? 'none'} firstPage={data} />}
          </>
        )}
      </div>
    </section>
  );
}
