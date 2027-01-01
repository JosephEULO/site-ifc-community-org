import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  COLLAB_IS_DEMO, EMPTY_JOB_FILTERS, EXPERIENCE_LABELS, filterJobs, JOB_DEPARTMENTS, listJobs, postingAccess, sortListings, UNION_LABELS,
  type Experience, type Job, type JobFilters, type JobTab, type ListingSort, type UnionStatus,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { EmptyState, Icon, MockBadge, Skeleton } from '@/design-system';
import { JobForm } from '@/features/collab/JobForm';
import { JobCoverImage, jobImages } from '@/features/collab/JobImages';
import { goldButton, outlineButton, PhotoHeader, Pill, SectionTitle, smallOutline, StudioCard } from '../kit';
import { deptText, experienceText, jobKindText, payTypeText, unionText } from './labels';
import { fmtNumber, t as tr, useT } from '@/core/i18n';
import { ClosingSoonCard, DeadlinePill, MyApplicationsCard, MyPostingsCard, PillTabs, PostCard, SaveListingButton, SearchBox, selectClass, useSavedListings } from './parts';

const PAGE = 10;
type IconName = Parameters<typeof Icon>[0]['name'];
/** 'Paid gig' or 'Crew call', in the language on screen. */
export const kindLabel = (kind: Job['kind']) => jobKindText(kind);

/** An icon for each department, so a job card has a picture without a photo. */
const DEPT_ICON: Record<string, IconName> = {
  Directing: 'chair', Producing: 'clipboard', Writing: 'pen', Production: 'walkie', Camera: 'camera', 'Lighting & Grip': 'bulb', Sound: 'mic',
  'Art Department': 'palette', 'Hair & Makeup': 'brush', Wardrobe: 'hanger', 'Hair, Makeup & Wardrobe': 'brush', 'Post-production': 'scissors',
  'VFX & Animation': 'cube', Acting: 'masks',
};
export function DeptTile({ department, className }: { department: string; className?: string }) {
  return (
    <span aria-hidden className={clsx('grid shrink-0 place-items-center rounded-lg border border-tungsten/40 bg-gradient-to-br from-gold-wash-2 to-ink text-tungsten', className)}>
      <Icon name={DEPT_ICON[department] ?? 'jobs'} className="size-1/2 [stroke-width:1.3]" />
    </span>
  );
}

/** The job's first image when it has one (Images on jobs), or its department picture as before. */
function JobThumb({ job, className }: { job: Job; className?: string }) {
  if (!jobImages(job).length) return <DeptTile department={job.department} className={className} />;
  return <JobCoverImage job={job} className={clsx('shrink-0 rounded-lg border border-line', className)} />;
}

const city = (j: Job) => (j.remote ? tr('studioOpportunities:Common.remote') : j.location.split(',')[0]?.trim() ?? '');
export const jobLine = (j: Job) => [deptText(j.department), kindLabel(j.kind), city(j)].filter(Boolean).join(' • ');

function JobPills({ job: j }: { job: Job }) {
  const { t } = useT('studioOpportunities');
  return (
    <div className="flex flex-wrap gap-1.5">
      {(j.positions ?? 1) > 1 && <Pill tone="violet">{t('Jobs.openings', { count: j.positions })}</Pill>}
      {j.experience && j.experience !== 'any' && <Pill tone="blue">{experienceText(j.experience)}</Pill>}
      {j.unionStatus && <Pill tone="neutral">{unionText(j.unionStatus)}</Pill>}
      <DeadlinePill applyBy={j.applyBy} />
    </div>
  );
}

const rateLine = (j: Job) => `${j.rate}${j.payType ? ` · ${payTypeText(j.payType)}` : ''}`;

/** One job as a row or a card: department picture, title, rate, the details that decide it, and a bookmark. */
export function JobCard({ job: j, saved, layout = 'list' }: { job: Job; saved: boolean; layout?: 'grid' | 'list' }) {
  const { t } = useT('studioOpportunities');
  if (layout === 'grid') {
    return (
      <li className="relative flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 transition hover:border-tungsten/60">
        <JobCoverImage job={j} className="aspect-video w-full rounded-lg" />
        <div className="flex items-start gap-3">
          <DeptTile department={j.department} className="size-14" />
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-lg font-medium leading-tight"><Link to={`/jobs/${j.id}`} className="after:absolute after:inset-0 hover:text-tungsten as-written">{j.title}</Link></h3>
            <p className="break-words text-sm text-text/85">{jobLine(j)}</p>
          </div>
          <span className="relative z-10"><SaveListingButton target={{ jobId: j.id }} saved={saved} title={j.title} /></span>
        </div>
        <p className="font-semibold text-tungsten">{rateLine(j)}</p>
        <JobPills job={j} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3">
      <JobThumb job={j} className="size-16" />
      <div className="min-w-[12rem] flex-1 basis-56">
        <h3 className="break-words text-lg font-medium leading-tight"><Link to={`/jobs/${j.id}`} className="hover:text-tungsten as-written">{j.title}</Link></h3>
        <p className="break-words text-sm text-text/85">{jobLine(j)}{j.dates ? ` • ${j.dates}` : ''}</p>
        <div className="mt-1.5"><JobPills job={j} /></div>
      </div>
      <p className="w-full font-semibold text-tungsten sm:w-auto sm:text-end">{rateLine(j)}</p>
      <div className="ms-auto flex flex-wrap items-center gap-2">
        <Link to={`/jobs/${j.id}`} className={clsx(smallOutline, 'px-4')}>{t('Jobs.viewJob')}<span className="sr-only">: {j.title}</span></Link>
        <SaveListingButton target={{ jobId: j.id }} saved={saved} title={j.title} />
      </div>
    </li>
  );
}

function Spotlight({ jobs }: { jobs: Job[] }) {
  const { t } = useT('studioOpportunities');
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="jobs-spotlight" className="flex flex-col gap-3">
      <SectionTitle id="jobs-spotlight">{t('Jobs.spotlightTitle')}</SectionTitle>
      <ul className="grid gap-4 md:grid-cols-2">
        {jobs.slice(0, 2).map((j) => (
          <li key={j.id} className="relative flex items-center gap-4 rounded-xl border border-tungsten/70 bg-gradient-to-r rtl:bg-gradient-to-l from-gold-wash to-surface p-5">
            <JobThumb job={j} className="size-16" />
            <div className="min-w-0">
              <Pill tone="goldSolid">{t('Common.spotlight')}</Pill>
              <h3 className="mt-1 font-display text-2xl leading-tight"><Link to={`/jobs/${j.id}`} className="after:absolute after:inset-0 hover:text-tungsten as-written">{j.title}</Link></h3>
              <p className="text-sm text-text/85">{jobLine(j)}</p>
              <p className="text-sm font-semibold text-tungsten">{rateLine(j)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Open jobs by department; a tap filters the list. */
function Departments({ jobs, current, onPick }: { jobs: Job[]; current: string; onPick: (d: string) => void }) {
  const { t } = useT('studioOpportunities');
  const counts = new Map<string, number>();
  for (const j of jobs) counts.set(j.department, (counts.get(j.department) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <StudioCard aria-labelledby="jobs-departments" className="flex flex-col gap-2 p-5">
      <SectionTitle id="jobs-departments">{t('Jobs.departments')}</SectionTitle>
      <ul className="flex flex-col">
        {[...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([d, n]) => (
          <li key={d}>
            <button type="button" aria-pressed={current === d} onClick={() => onPick(current === d ? '' : d)}
              className={clsx('flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-start text-sm transition hover:bg-surface-2', current === d && 'text-tungsten')}>
              <span className="flex min-w-0 items-center gap-2.5 break-words"><Icon name={DEPT_ICON[d] ?? 'jobs'} className="size-4 shrink-0 text-tungsten" />{deptText(d)}</span>
              <span className="rounded-full bg-tungsten px-2 text-xs font-semibold text-ink">{fmtNumber(n)}</span>
            </button>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

/**
 * The Job Board in the Studio layout (Builder 2, 2026-11-16): a photo header, tabs (All, Paid Gigs, Crew Calls,
 * Remote, Saved, My Jobs), search with department, experience, union and place filters, the staff-picked Spotlight,
 * rows or cards, and a right column to post, follow your applications and jobs, see what closes soon and browse by
 * department. Every job shows its rate. Collective+ Creator and up post; any member whose plan includes it applies.
 */
export function StudioJobs() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const access = postingAccess(viewer);
  const { t } = useT('studioOpportunities');
  const [tab, setTab] = useState<JobTab>('all');
  const [filters, setFilters] = useState<JobFilters>(EMPTY_JOB_FILTERS);
  const [sort, setSort] = useState<ListingSort>('newest');
  const [layout, setLayout] = useState<'grid' | 'list'>('list');
  const [shown, setShown] = useState(PAGE);
  const [posting, setPosting] = useState(false);
  const ids = { department: useId(), experience: useId(), union: useId(), location: useId(), sort: useId() };
  const query = useDeferredValue(filters.query);
  const { data: jobs = [], isLoading } = useQuery({ queryKey: ['jobs', account.id, version], queryFn: () => listJobs(viewer), enabled: signedIn });
  const saved = useSavedListings();
  const set = <K extends keyof JobFilters>(k: K, v: JobFilters[K]) => { setFilters((f) => ({ ...f, [k]: v })); setShown(PAGE); };

  const results = useMemo(() => sortListings(filterJobs(jobs, tab, { ...filters, query }, saved, viewer.member?.id), sort), [jobs, tab, filters, query, saved, viewer.member?.id, sort]);
  const savedCount = jobs.filter((j) => saved.has(`job:${j.id}`)).length;
  const tabs = [
    { id: 'all' as const, label: t('Jobs.tabs.all'), icon: 'jobs' as const },
    { id: 'gig' as const, label: t('Jobs.tabs.gig'), icon: 'spark' as const },
    { id: 'crew_call' as const, label: t('Jobs.tabs.crew_call'), icon: 'members' as const },
    { id: 'remote' as const, label: t('Jobs.tabs.remote'), icon: 'globe' as const },
    ...(signedIn ? [{ id: 'saved' as const, label: t('Jobs.tabs.saved'), icon: 'saved' as const, count: savedCount }] : []),
    ...(access.canPostJob ? [{ id: 'mine' as const, label: t('Jobs.tabs.mine'), icon: 'film' as const }] : []),
  ];
  const filtered = Boolean(filters.query || filters.department || filters.experience || filters.union || filters.location);
  const departments = filters.department && !(JOB_DEPARTMENTS as readonly string[]).includes(filters.department) ? [filters.department, ...JOB_DEPARTMENTS] : JOB_DEPARTMENTS;
  const tabLabel = tabs.find((x) => x.id === tab)?.label ?? t('Jobs.tabs.all');

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="jobs-header" photoLabel={t('Jobs.photoLabel')} eyebrow={t('Jobs.title')} title={t('Jobs.title')}
        actions={!signedIn ? <Link to="/join" className={goldButton}>{t('Common.joinFree')}</Link> : COLLAB_IS_DEMO ? <MockBadge>{t('Jobs.sample')}</MockBadge> : undefined}>
        {t('Jobs.intro')}
      </PhotoHeader>

      {!signedIn ? (
        <EmptyState title={t('Jobs.membersOnly')}>{t('Jobs.membersOnlyBody')}</EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <PillTabs tabs={tabs} current={tab} onChange={(id) => { setTab(id); setShown(PAGE); }} label={t('Jobs.kinds')} />

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <SearchBox value={filters.query} onChange={(v) => set('query', v)} label={t('Jobs.search')} placeholder={t('Jobs.searchPlaceholder')} />
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={ids.sort} className="text-sm text-text/85">{t('Common.sortBy')}</label>
                  <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as ListingSort)} className={selectClass}>
                    <option value="newest">{t('Common.newest')}</option>
                    <option value="closing">{t('Common.closingSoon')}</option>
                  </select>
                  <div role="group" aria-label={t('Common.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['list', 'grid'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Common.grid') : t('Common.list')} onClick={() => setLayout(l)}
                        className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                        <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.department} className="sr-only">{t('Jobs.department')}</label>
                <select id={ids.department} value={filters.department} onChange={(e) => set('department', e.target.value)} className={selectClass}>
                  <option value="">{t('Jobs.allDepartments')}</option>
                  {departments.map((d) => <option key={d} value={d}>{deptText(d)}</option>)}
                </select>
                <label htmlFor={ids.experience} className="sr-only">{t('Jobs.experience')}</label>
                <select id={ids.experience} value={filters.experience} onChange={(e) => set('experience', e.target.value as '' | Experience)} className={selectClass}>
                  <option value="">{t('Jobs.anyExperience')}</option>
                  {(Object.keys(EXPERIENCE_LABELS) as Experience[]).filter((v) => v !== 'any').map((v) => <option key={v} value={v}>{experienceText(v)}</option>)}
                </select>
                <label htmlFor={ids.union} className="sr-only">{t('Common.union')}</label>
                <select id={ids.union} value={filters.union} onChange={(e) => set('union', e.target.value as '' | UnionStatus)} className={selectClass}>
                  <option value="">{t('Common.anyUnion')}</option>
                  {(Object.keys(UNION_LABELS) as UnionStatus[]).filter((v) => v !== 'either').map((v) => <option key={v} value={v}>{unionText(v)}</option>)}
                </select>
                <label htmlFor={ids.location} className="sr-only">{t('Jobs.location')}</label>
                <input id={ids.location} value={filters.location} onChange={(e) => set('location', e.target.value)} placeholder={t('Jobs.cityState')} className={clsx(selectClass, 'w-40')} />
                {filtered && <button type="button" className="text-sm font-medium text-tungsten hover:underline" onClick={() => { setFilters(EMPTY_JOB_FILTERS); setShown(PAGE); }}>{t('Common.reset')}</button>}
              </div>
            </div>

            {tab === 'all' && !filtered && <Spotlight jobs={jobs.filter((j) => j.featured)} />}

            <section aria-labelledby="jobs-list-title" className="flex flex-col gap-4">
              <SectionTitle id="jobs-list-title">{tab === 'all' ? t('Jobs.open') : tabLabel}</SectionTitle>
              {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                <EmptyState level="h3" title={tab === 'saved' ? t('Common.nothingSaved') : tab === 'mine' ? t('Jobs.noneMine') : t('Jobs.noMatch')}>
                  {tab === 'saved' ? t('Jobs.savedBody') : tab === 'mine' ? t('Common.postOne') : t('Jobs.noMatchBody')}
                </EmptyState>
              ) : (
                <>
                  <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-3'}>
                    {results.slice(0, shown).map((j) => <JobCard key={j.id} job={j} saved={saved.has(`job:${j.id}`)} layout={layout} />)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p role="status" className="text-sm text-text/85">{t('Jobs.showing', { shown: Math.min(shown, results.length), count: results.length })}</p>
                    {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>{t('Common.loadMore')}</button>}
                  </div>
                </>
              )}
            </section>
          </div>

          <aside aria-label={t('Jobs.aside')} className="flex flex-col gap-5">
            <PostCard can={access.canPostJob} label={t('Jobs.post')} note={t('Jobs.postNote')} onPost={() => setPosting(true)}
              upgrade={t('Jobs.upgrade')} />
            <MyApplicationsCard kind="job" title={t('Common.myApplications')} />
            <MyPostingsCard kind="job" title={t('Jobs.myPosts')} />
            <ClosingSoonCard items={jobs} kind="job" title={t('Common.closingSoonTitle')} />
            <Departments jobs={jobs} current={filters.department} onPick={(d) => set('department', d)} />
          </aside>
        </div>
      )}
      {posting && <JobForm onClose={() => setPosting(false)} />}
    </div>
  );
}
