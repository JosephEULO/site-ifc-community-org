import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { getProjects } from '@/core/api';
import {
  callRoles, COLLAB_IS_DEMO, EMPTY_CASTING_FILTERS, filterCalls, listCastingCalls, postingAccess, PRODUCTION_LABELS, ROLE_KIND_LABELS, sortListings, UNION_LABELS,
  type CastingCall, type CastingFilters, type CastingTab, type ListingSort, type ProductionType, type UnionStatus,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { ProjectPreview } from '@/core/types';
import { EmptyState, Icon, MockBadge, Skeleton } from '@/design-system';
import { CastingCallForm } from '@/features/collab/CastingCallForm';
import { goldButton, outlineButton, PhotoHeader, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { ClosingSoonCard, DeadlinePill, MyApplicationsCard, MyPostingsCard, PillTabs, PostCard, SaveListingButton, SearchBox, selectClass, useSavedListings } from './parts';

const PAGE = 9;
const city = (location: string) => location.split(',').slice(-1)[0]?.trim() ?? '';

/** "Non-union · 2 roles · NJ", as on the mockup's casting card. */
export function castingLine(c: CastingCall): string {
  const n = callRoles(c).length;
  return [c.unionStatus ? UNION_LABELS[c.unionStatus] : null, n > 1 ? `${n} roles` : callRoles(c)[0]?.name, c.remote ? 'Remote' : city(c.location)].filter(Boolean).join(' • ');
}

function CallPhoto({ call, project, className }: { call: CastingCall; project?: ProjectPreview; className?: string }) {
  const photo = photoOr(project?.still, useStudioPhoto(poolPhoto('casting', call.id)));
  return <PhotoImg photo={photo} className={className} />;
}

/** One casting call as a card: picture, roles, pay, the deadline and a bookmark. */
export function CastingCard({ call: c, project, saved, layout = 'grid' }: { call: CastingCall; project?: ProjectPreview; saved: boolean; layout?: 'grid' | 'list' }) {
  const roles = callRoles(c);
  const kinds = [...new Set(roles.map((r) => r.kind).filter((k): k is NonNullable<typeof k> => Boolean(k)))];
  const pills = (
    <div className="flex flex-wrap gap-1.5">
      {c.productionType && <Pill tone="violet">{PRODUCTION_LABELS[c.productionType]}</Pill>}
      {kinds.slice(0, 3).map((k) => <Pill key={k} tone="gold">{ROLE_KIND_LABELS[k]}</Pill>)}
      <DeadlinePill applyBy={c.applyBy} />
    </div>
  );
  const pay = <p className="text-sm text-text/85"><span className={c.paid ? 'font-medium text-success' : ''}>{c.paid ? c.pay : 'Unpaid'}</span>{c.shootDates ? ` · ${c.shootDates}` : ''}</p>;
  if (layout === 'list') {
    return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3">
        <Link to={`/casting/${c.id}`} className="block h-20 w-32 shrink-0 overflow-hidden rounded-lg" tabIndex={-1} aria-hidden><CallPhoto call={c} project={project} /></Link>
        <div className="min-w-[12rem] flex-1 basis-56">
          <h3 className="truncate text-lg font-medium leading-tight"><Link to={`/casting/${c.id}`} className="hover:text-tungsten">{c.title}</Link></h3>
          <p className="break-words text-sm text-text/85">{castingLine(c)}</p>
          {pay}
        </div>
        <div className="hidden lg:block">{pills}</div>
        <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Link to={`/casting/${c.id}`} className={clsx(smallOutline, 'px-4')}>View roles<span className="sr-only">: {c.title}</span></Link>
          <SaveListingButton target={{ castingCallId: c.id }} saved={saved} title={c.title} />
        </div>
      </li>
    );
  }
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition hover:border-tungsten/60">
      <div className="relative h-40">
        <CallPhoto call={c} project={project} />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" />
        <span className="absolute right-2 top-2 z-10"><SaveListingButton target={{ castingCallId: c.id }} saved={saved} title={c.title} /></span>
        <div className="absolute inset-x-3 bottom-2">
          <p className="studio-eyebrow text-[11px]">Casting call</p>
          <h3 className="line-clamp-2 text-lg font-medium leading-tight"><Link to={`/casting/${c.id}`} className="after:absolute after:inset-0 hover:text-tungsten">{c.title}</Link></h3>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <p className="text-sm text-text/85">{castingLine(c)}</p>
        {pay}
        {pills}
        {project && <p className="mt-auto truncate text-xs text-text/85">For {project.title}</p>}
      </div>
    </li>
  );
}

/** Staff-picked calls, wide, above the list (the Spotlight). */
function Spotlight({ calls, projects }: { calls: CastingCall[]; projects: ProjectPreview[] }) {
  if (!calls.length) return null;
  return (
    <section aria-labelledby="casting-spotlight" className="flex flex-col gap-3">
      <SectionTitle id="casting-spotlight">Casting Spotlight</SectionTitle>
      <ul className="grid gap-4 md:grid-cols-2">
        {calls.slice(0, 2).map((c) => {
          const project = projects.find((p) => p.id === c.projectId);
          return (
            <li key={c.id} className="relative isolate flex min-h-48 overflow-hidden rounded-xl border border-tungsten/70">
              <div className="absolute inset-0 -z-10"><CallPhoto call={c} project={project} /></div>
              <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/75 to-transparent" />
              <div className="flex max-w-sm flex-col justify-end gap-2 p-5">
                <Pill tone="goldSolid" className="self-start">Spotlight</Pill>
                <h3 className="font-display text-2xl leading-tight"><Link to={`/casting/${c.id}`} className="after:absolute after:inset-0 hover:text-tungsten">{c.title}</Link></h3>
                <p className="text-sm text-text/85">{castingLine(c)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Casting Calls in the Studio layout (Builder 2, 2026-11-16): a photo header, role tabs (Lead, Supporting, Background,
 * Voice, Saved, My calls), search with union, production and pay filters, the staff-picked Spotlight, cards in a grid
 * or list, and a right column to post, follow your applications and your own calls, and see what closes soon.
 * Filmmaker tier and up post; Talent tier and up apply. A switch in Admin, Modules turns the whole page off.
 */
export function StudioCasting() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const access = postingAccess(viewer);
  const [tab, setTab] = useState<CastingTab>('all');
  const [filters, setFilters] = useState<CastingFilters>(EMPTY_CASTING_FILTERS);
  const [sort, setSort] = useState<ListingSort>('newest');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [shown, setShown] = useState(PAGE);
  const [posting, setPosting] = useState(false);
  const ids = { union: useId(), production: useId(), pay: useId(), sort: useId() };
  const query = useDeferredValue(filters.query);
  const { data: calls = [], isLoading } = useQuery({ queryKey: ['casting', account.id, version], queryFn: () => listCastingCalls(viewer), enabled: signedIn });
  const { data: projects = [] } = useQuery({ queryKey: ['projects', version], queryFn: getProjects, enabled: signedIn });
  const saved = useSavedListings();
  const set = <K extends keyof CastingFilters>(k: K, v: CastingFilters[K]) => { setFilters((f) => ({ ...f, [k]: v })); setShown(PAGE); };

  const results = useMemo(() => sortListings(filterCalls(calls, tab, { ...filters, query }, saved, viewer.member?.id), sort), [calls, tab, filters, query, saved, viewer.member?.id, sort]);
  const spotlight = calls.filter((c) => c.featured);
  const savedCount = calls.filter((c) => saved.has(`casting:${c.id}`)).length;
  const tabs = [
    { id: 'all' as const, label: 'All Roles', icon: 'casting' as const },
    { id: 'lead' as const, label: 'Lead', icon: 'masks' as const },
    { id: 'supporting' as const, label: 'Supporting', icon: 'members' as const },
    { id: 'background' as const, label: 'Background', icon: 'users' as const },
    { id: 'voice' as const, label: 'Voice', icon: 'mic' as const },
    ...(signedIn ? [{ id: 'saved' as const, label: 'Saved', icon: 'saved' as const, count: savedCount }] : []),
    ...(access.canPostCasting ? [{ id: 'mine' as const, label: 'My Calls', icon: 'film' as const }] : []),
  ];
  const filtered = Boolean(filters.query || filters.union || filters.production || filters.pay || filters.remote);

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="casting-header" photoLabel="Casting Calls header" eyebrow="Casting Calls" title="Casting Calls"
        actions={!signedIn ? <Link to="/join" className={goldButton}>Join free</Link> : COLLAB_IS_DEMO ? <MockBadge>Sample calls</MockBadge> : undefined}>
        Auditions and roles across the Collective. Find your next part, or cast your project.
      </PhotoHeader>

      {!signedIn ? (
        <EmptyState title="Casting calls are for members">Join free to see open roles, and apply from the Talent tier up.</EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <PillTabs tabs={tabs} current={tab} onChange={(t) => { setTab(t); setShown(PAGE); }} label="Kinds of role" />

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <SearchBox value={filters.query} onChange={(v) => set('query', v)} label="Search casting calls" placeholder="Search by title, role, city, or keyword…" />
                <div className="flex items-center gap-2">
                  <label htmlFor={ids.sort} className="text-sm text-text/85">Sort by</label>
                  <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as ListingSort)} className={selectClass}>
                    <option value="newest">Newest</option>
                    <option value="closing">Closing soon</option>
                  </select>
                  <div role="group" aria-label="Layout" className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['grid', 'list'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? 'Grid' : 'List'} onClick={() => setLayout(l)}
                        className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                        <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.union} className="sr-only">Union status</label>
                <select id={ids.union} value={filters.union} onChange={(e) => set('union', e.target.value as '' | UnionStatus)} className={selectClass}>
                  <option value="">Any union status</option>
                  {Object.entries(UNION_LABELS).filter(([v]) => v !== 'either').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label htmlFor={ids.production} className="sr-only">Production</label>
                <select id={ids.production} value={filters.production} onChange={(e) => set('production', e.target.value as '' | ProductionType)} className={selectClass}>
                  <option value="">Any production</option>
                  {Object.entries(PRODUCTION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label htmlFor={ids.pay} className="sr-only">Pay</label>
                <select id={ids.pay} value={filters.pay} onChange={(e) => set('pay', e.target.value as CastingFilters['pay'])} className={selectClass}>
                  <option value="">Paid or unpaid</option>
                  <option value="paid">Paid only</option>
                  <option value="unpaid">Unpaid only</option>
                </select>
                <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                  <input type="checkbox" checked={filters.remote} onChange={(e) => set('remote', e.target.checked)} />Remote
                </label>
                {filtered && <button type="button" className="text-sm font-medium text-tungsten hover:underline" onClick={() => { setFilters(EMPTY_CASTING_FILTERS); setShown(PAGE); }}>Reset</button>}
              </div>
            </div>

            {tab === 'all' && !filtered && <Spotlight calls={spotlight} projects={projects} />}

            <section aria-labelledby="casting-list-title" className="flex flex-col gap-4">
              <SectionTitle id="casting-list-title">{tabs.find((t) => t.id === tab)?.label === 'All Roles' ? 'Open Casting Calls' : tabs.find((t) => t.id === tab)?.label}</SectionTitle>
              {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                <EmptyState level="h3" title={tab === 'saved' ? 'Nothing saved yet' : tab === 'mine' ? 'You haven’t posted a call yet' : 'No casting calls match'}>
                  {tab === 'saved' ? 'Tap the bookmark on a call to keep it here.' : tab === 'mine' ? 'Post one and the applications come to you.' : 'Try another kind of role or reset the filters.'}
                </EmptyState>
              ) : (
                <>
                  <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-3'}>
                    {results.slice(0, shown).map((c) => <CastingCard key={c.id} call={c} project={projects.find((p) => p.id === c.projectId)} saved={saved.has(`casting:${c.id}`)} layout={layout} />)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p role="status" className="text-sm text-text/85">Showing {Math.min(shown, results.length)} of {results.length} casting {results.length === 1 ? 'call' : 'calls'}</p>
                    {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>Load more</button>}
                  </div>
                </>
              )}
            </section>
          </div>

          <aside aria-label="Your casting" className="flex flex-col gap-5">
            <PostCard can={access.canPostCasting} label="Post a Casting Call" note="Applications come to you only." onPost={() => setPosting(true)}
              upgrade={access.canApplyCasting ? 'Posting casting calls starts at the Filmmaker tier.' : 'Applying to casting calls starts at the Talent tier.'} />
            <MyApplicationsCard kind="casting" title="My Applications" />
            <MyPostingsCard kind="casting" title="My Casting Calls" />
            <ClosingSoonCard items={calls} kind="casting" title="Closing Soon" />
            <StudioCard aria-labelledby="casting-about" className="flex flex-col gap-2 p-5 text-sm text-text/85">
              <SectionTitle id="casting-about">About Casting Calls</SectionTitle>
              <p>Every application goes only to the person who posted the call, with your profile and reel.</p>
              <p>Keep your <Link to="/talent" className="text-tungsten hover:underline">Actors &amp; Crew</Link> listing current so casting directors can find you too.</p>
            </StudioCard>
          </aside>
        </div>
      )}
      {posting && <CastingCallForm onClose={() => setPosting(false)} />}
    </div>
  );
}
