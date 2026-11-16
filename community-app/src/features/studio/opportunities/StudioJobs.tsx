import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  COLLAB_IS_DEMO, EMPTY_JOB_FILTERS, EXPERIENCE_LABELS, filterJobs, JOB_DEPARTMENTS, listJobs, PAY_TYPE_LABELS, postingAccess, sortListings, UNION_LABELS,
  type Experience, type Job, type JobFilters, type JobTab, type ListingSort, type UnionStatus,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { EmptyState, Icon, MockBadge, Skeleton } from '@/design-system';
import { JobForm } from '@/features/collab/JobForm';
import { goldButton, outlineButton, PhotoHeader, Pill, SectionTitle, smallOutline, StudioCard } from '../kit';
import { ClosingSoonCard, DeadlinePill, MyApplicationsCard, MyPostingsCard, PillTabs, PostCard, SaveListingButton, SearchBox, selectClass, useSavedListings } from './parts';

const PAGE = 10;
type IconName = Parameters<typeof Icon>[0]['name'];
export const KIND_LABEL: Record<Job['kind'], string> = { gig: 'Paid gig', crew_call: 'Crew call' };

/** An icon for each department, so a job card has a picture without a photo. */
const DEPT_ICON: Record<string, IconName> = {
  Directing: 'chair', Producing: 'projects', Writing: 'quote', Production: 'members', Camera: 'film', 'Lighting & Grip': 'sun', Sound: 'mic',
  'Art Department': 'image', 'Hair, Makeup & Wardrobe': 'masks', 'Post-production': 'monitor', 'VFX & Animation': 'spark', Acting: 'masks',
};
export function DeptTile({ department, className }: { department: string; className?: string }) {
  return (
    <span aria-hidden className={clsx('grid shrink-0 place-items-center rounded-lg border border-tungsten/40 bg-gradient-to-br from-[#3a2a14] to-ink text-tungsten', className)}>
      <Icon name={DEPT_ICON[department] ?? 'jobs'} className="size-1/2 [stroke-width:1.3]" />
    </span>
  );
}

const city = (j: Job) => (j.remote ? 'Remote' : j.location.split(',')[0]?.trim() ?? '');
export const jobLine = (j: Job) => [j.department, KIND_LABEL[j.kind], city(j)].filter(Boolean).join(' • ');

function JobPills({ job: j }: { job: Job }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(j.positions ?? 1) > 1 && <Pill tone="violet">{j.positions} openings</Pill>}
      {j.experience && j.experience !== 'any' && <Pill tone="blue">{EXPERIENCE_LABELS[j.experience]}</Pill>}
      {j.unionStatus && <Pill tone="neutral">{UNION_LABELS[j.unionStatus]}</Pill>}
      <DeadlinePill applyBy={j.applyBy} />
    </div>
  );
}

const rateLine = (j: Job) => `${j.rate}${j.payType ? ` · ${PAY_TYPE_LABELS[j.payType]}` : ''}`;

/** One job as a row or a card: department picture, title, rate, the details that decide it, and a bookmark. */
export function JobCard({ job: j, saved, layout = 'list' }: { job: Job; saved: boolean; layout?: 'grid' | 'list' }) {
  if (layout === 'grid') {
    return (
      <li className="relative flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 transition hover:border-tungsten/60">
        <div className="flex items-start gap-3">
          <DeptTile department={j.department} className="size-14" />
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-lg font-medium leading-tight"><Link to={`/jobs/${j.id}`} className="after:absolute after:inset-0 hover:text-tungsten">{j.title}</Link></h3>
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
      <DeptTile department={j.department} className="size-16" />
      <div className="min-w-[12rem] flex-1 basis-56">
        <h3 className="truncate text-lg font-medium leading-tight"><Link to={`/jobs/${j.id}`} className="hover:text-tungsten">{j.title}</Link></h3>
        <p className="break-words text-sm text-text/85">{jobLine(j)}{j.dates ? ` • ${j.dates}` : ''}</p>
        <div className="mt-1.5"><JobPills job={j} /></div>
      </div>
      <p className="w-full font-semibold text-tungsten sm:w-auto sm:text-right">{rateLine(j)}</p>
      <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
        <Link to={`/jobs/${j.id}`} className={clsx(smallOutline, 'px-4')}>View job<span className="sr-only">: {j.title}</span></Link>
        <SaveListingButton target={{ jobId: j.id }} saved={saved} title={j.title} />
      </div>
    </li>
  );
}

function Spotlight({ jobs }: { jobs: Job[] }) {
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="jobs-spotlight" className="flex flex-col gap-3">
      <SectionTitle id="jobs-spotlight">Job Spotlight</SectionTitle>
      <ul className="grid gap-4 md:grid-cols-2">
        {jobs.slice(0, 2).map((j) => (
          <li key={j.id} className="relative flex items-center gap-4 rounded-xl border border-tungsten/70 bg-gradient-to-r from-[#2a2010] to-surface p-5">
            <DeptTile department={j.department} className="size-16" />
            <div className="min-w-0">
              <Pill tone="goldSolid">Spotlight</Pill>
              <h3 className="mt-1 font-display text-2xl leading-tight"><Link to={`/jobs/${j.id}`} className="after:absolute after:inset-0 hover:text-tungsten">{j.title}</Link></h3>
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
  const counts = new Map<string, number>();
  for (const j of jobs) counts.set(j.department, (counts.get(j.department) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <StudioCard aria-labelledby="jobs-departments" className="flex flex-col gap-2 p-5">
      <SectionTitle id="jobs-departments">Departments</SectionTitle>
      <ul className="flex flex-col">
        {[...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([d, n]) => (
          <li key={d}>
            <button type="button" aria-pressed={current === d} onClick={() => onPick(current === d ? '' : d)}
              className={clsx('flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm transition hover:bg-surface-2', current === d && 'text-tungsten')}>
              <span className="flex items-center gap-2.5"><Icon name={DEPT_ICON[d] ?? 'jobs'} className="size-4 text-tungsten" />{d}</span>
              <span className="rounded-full bg-tungsten px-2 text-xs font-semibold text-ink">{n}</span>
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
 * department. Every job shows its rate. Filmmaker tier and up post; any member whose plan includes it applies.
 */
export function StudioJobs() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const access = postingAccess(viewer);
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
    { id: 'all' as const, label: 'All Jobs', icon: 'jobs' as const },
    { id: 'gig' as const, label: 'Paid Gigs', icon: 'spark' as const },
    { id: 'crew_call' as const, label: 'Crew Calls', icon: 'members' as const },
    { id: 'remote' as const, label: 'Remote', icon: 'globe' as const },
    ...(signedIn ? [{ id: 'saved' as const, label: 'Saved', icon: 'saved' as const, count: savedCount }] : []),
    ...(access.canPostJob ? [{ id: 'mine' as const, label: 'My Jobs', icon: 'film' as const }] : []),
  ];
  const filtered = Boolean(filters.query || filters.department || filters.experience || filters.union || filters.location);
  const departments = filters.department && !(JOB_DEPARTMENTS as readonly string[]).includes(filters.department) ? [filters.department, ...JOB_DEPARTMENTS] : JOB_DEPARTMENTS;
  const tabLabel = tabs.find((t) => t.id === tab)?.label ?? 'All Jobs';

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="jobs-header" photoLabel="Job Board header" eyebrow="Job Board" title="Job Board"
        actions={!signedIn ? <Link to="/join" className={goldButton}>Join free</Link> : COLLAB_IS_DEMO ? <MockBadge>Sample jobs</MockBadge> : undefined}>
        Paid gigs and crew calls from members’ productions. Every listing shows its rate.
      </PhotoHeader>

      {!signedIn ? (
        <EmptyState title="The Job Board is for members">Join free to see paid gigs and crew calls across the Collective.</EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <PillTabs tabs={tabs} current={tab} onChange={(t) => { setTab(t); setShown(PAGE); }} label="Kinds of job" />

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <SearchBox value={filters.query} onChange={(v) => set('query', v)} label="Search jobs" placeholder="Search by title, department, city, or keyword…" />
                <div className="flex items-center gap-2">
                  <label htmlFor={ids.sort} className="text-sm text-text/85">Sort by</label>
                  <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as ListingSort)} className={selectClass}>
                    <option value="newest">Newest</option>
                    <option value="closing">Closing soon</option>
                  </select>
                  <div role="group" aria-label="Layout" className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['list', 'grid'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? 'Grid' : 'List'} onClick={() => setLayout(l)}
                        className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                        <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.department} className="sr-only">Department</label>
                <select id={ids.department} value={filters.department} onChange={(e) => set('department', e.target.value)} className={selectClass}>
                  <option value="">All departments</option>
                  {departments.map((d) => <option key={d}>{d}</option>)}
                </select>
                <label htmlFor={ids.experience} className="sr-only">Experience</label>
                <select id={ids.experience} value={filters.experience} onChange={(e) => set('experience', e.target.value as '' | Experience)} className={selectClass}>
                  <option value="">Any experience</option>
                  {Object.entries(EXPERIENCE_LABELS).filter(([v]) => v !== 'any').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label htmlFor={ids.union} className="sr-only">Union status</label>
                <select id={ids.union} value={filters.union} onChange={(e) => set('union', e.target.value as '' | UnionStatus)} className={selectClass}>
                  <option value="">Any union status</option>
                  {Object.entries(UNION_LABELS).filter(([v]) => v !== 'either').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label htmlFor={ids.location} className="sr-only">Location</label>
                <input id={ids.location} value={filters.location} onChange={(e) => set('location', e.target.value)} placeholder="City or state" className={clsx(selectClass, 'w-40')} />
                {filtered && <button type="button" className="text-sm font-medium text-tungsten hover:underline" onClick={() => { setFilters(EMPTY_JOB_FILTERS); setShown(PAGE); }}>Reset</button>}
              </div>
            </div>

            {tab === 'all' && !filtered && <Spotlight jobs={jobs.filter((j) => j.featured)} />}

            <section aria-labelledby="jobs-list-title" className="flex flex-col gap-4">
              <SectionTitle id="jobs-list-title">{tab === 'all' ? 'Open Jobs' : tabLabel}</SectionTitle>
              {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                <EmptyState level="h3" title={tab === 'saved' ? 'Nothing saved yet' : tab === 'mine' ? 'You haven’t posted a job yet' : 'No jobs match'}>
                  {tab === 'saved' ? 'Tap the bookmark on a job to keep it here.' : tab === 'mine' ? 'Post one and the applications come to you.' : 'Try another department or reset the filters.'}
                </EmptyState>
              ) : (
                <>
                  <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-3'}>
                    {results.slice(0, shown).map((j) => <JobCard key={j.id} job={j} saved={saved.has(`job:${j.id}`)} layout={layout} />)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p role="status" className="text-sm text-text/85">Showing {Math.min(shown, results.length)} of {results.length} {results.length === 1 ? 'job' : 'jobs'}</p>
                    {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>Load more</button>}
                  </div>
                </>
              )}
            </section>
          </div>

          <aside aria-label="Your jobs" className="flex flex-col gap-5">
            <PostCard can={access.canPostJob} label="Post a Job" note="Every job lists its pay. Applications come to you only." onPost={() => setPosting(true)}
              upgrade="Posting on the Job Board starts at the Filmmaker tier." />
            <MyApplicationsCard kind="job" title="My Applications" />
            <MyPostingsCard kind="job" title="My Job Posts" />
            <ClosingSoonCard items={jobs} kind="job" title="Closing Soon" />
            <Departments jobs={jobs} current={filters.department} onPick={(d) => set('department', d)} />
          </aside>
        </div>
      )}
      {posting && <JobForm onClose={() => setPosting(false)} />}
    </div>
  );
}
