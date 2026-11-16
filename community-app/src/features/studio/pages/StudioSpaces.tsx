import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getSpaces, spaceMemberCount } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getMySpaceInvites, getMySpaceRequests, getSpaceDirectory } from '@/core/spacesDir';
import type { Space } from '@/core/types';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { outlineButton, PhotoHeader } from '../kit';
import {
  AboutSpaces, CreateSpaceButton, FeaturedSpaces, InvitesList, MyRequestsList, MySpacesCard, SpaceCard, UpcomingSpaceEvents, type DirSpace,
} from '../spaces/SpacesParts';

/**
 * Spaces in the Studio layout (Joey's mockup 07, 2026-11-16, his yes to every default): the photo header, tabs for
 * All Spaces, My Spaces, Explore and My Invites (the Active tab dropped), search with type and topic filters, grid or
 * list, the staff-picked Featured Spaces, every Space with a sort, and the side column with Create a Space (Request a
 * Space for members), My Spaces with new-post dots, Upcoming Space Events and About Spaces. Private Spaces show a lock.
 */
type Tab = 'all' | 'mine' | 'explore' | 'invites' | 'requests';
type Sort = 'active' | 'members' | 'newest' | 'name';
type IconName = Parameters<typeof Icon>[0]['name'];
const PAGE = 12;
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'all', label: 'All Spaces', icon: 'spaces' },
  { id: 'mine', label: 'My Spaces', icon: 'spark' },
  { id: 'explore', label: 'Explore', icon: 'users' },
  { id: 'invites', label: 'My Invites', icon: 'link' },
  { id: 'requests', label: 'My Requests', icon: 'list' },
];
const TYPES: { id: '' | Space['visibility']; label: string }[] = [
  { id: '', label: 'All Types' }, { id: 'public', label: 'Open' }, { id: 'members', label: 'Members only' }, { id: 'private', label: 'Private' },
];
/** The Lounge and the Lab have their own places; this page lists the other Spaces. */
const listed = (s: Space) => s.id !== 'space-collective' && s.slug !== 'lounge' && s.slug !== 'lab';

export function StudioSpaces() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.some((t) => t.id === tabParam) ? tabParam : 'all';
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const [type, setType] = useState<'' | Space['visibility']>('');
  const [topic, setTopic] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<Sort>('active');
  const [shown, setShown] = useState(PAGE);
  const ids = { type: useId(), topic: useId(), sort: useId() };
  const signedIn = Boolean(viewer.member);

  const { data: spaces, isLoading } = useQuery({ queryKey: ['spaces', account.id, version], placeholderData: keepAcrossVersions(['spaces', account.id, version]), queryFn: () => getSpaces(viewer) });
  const { data: dir = [] } = useQuery({ queryKey: ['space-directory', account.id, version], placeholderData: keepAcrossVersions(['space-directory', account.id, version]), queryFn: () => getSpaceDirectory(viewer) });
  const { data: invites = [] } = useQuery({ queryKey: ['my-space-invites', account.id, version], placeholderData: keepAcrossVersions(['my-space-invites', account.id, version]), queryFn: () => getMySpaceInvites(viewer), enabled: signedIn });
  const { data: requests = [] } = useQuery({ queryKey: ['space-requests-mine', account.id, version], placeholderData: keepAcrossVersions(['space-requests-mine', account.id, version]), queryFn: () => getMySpaceRequests(viewer), enabled: signedIn });

  const all: DirSpace[] = useMemo(() => {
    const byId = new Map(dir.map((d) => [d.id, d]));
    return (spaces ?? []).filter(listed).map((s) => ({ ...s, dir: byId.get(s.id) }));
  }, [spaces, dir]);
  const mine = useMemo(() => new Set(viewer.spaceIds), [viewer.spaceIds]);
  const featured = useMemo(() => all.filter((s) => s.dir?.featuredRank != null).sort((a, b) => a.dir!.featuredRank! - b.dir!.featuredRank!), [all]);
  const featuredIds = featured.map((s) => s.id);
  const topics = useMemo(() => [...new Set(all.flatMap((s) => s.dir?.topics ?? []))].sort((a, b) => a.localeCompare(b)), [all]);

  const results = useMemo(() => {
    const base = all.filter((s) => (tab === 'mine' ? mine.has(s.id) : tab === 'explore' ? !mine.has(s.id) : true)
      && (!type || s.visibility === type)
      && (!topic || (s.dir?.topics ?? []).includes(topic))
      && (!deferred || [s.name, s.tagline, ...(s.dir?.topics ?? [])].some((t) => t.toLowerCase().includes(deferred))));
    const by: Record<Sort, (a: DirSpace, b: DirSpace) => number> = {
      active: (a, b) => (b.dir?.activeScore ?? 0) - (a.dir?.activeScore ?? 0) || spaceMemberCount(b) - spaceMemberCount(a),
      members: (a, b) => spaceMemberCount(b) - spaceMemberCount(a),
      newest: (a, b) => all.indexOf(b) - all.indexOf(a),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...base].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [all, tab, mine, type, topic, deferred, sort]);
  const mySpaces = useMemo(() => all.filter((s) => mine.has(s.id)).sort((a, b) => Number(Boolean(b.dir?.hasNew)) - Number(Boolean(a.dir?.hasNew))), [all, mine]);

  const chooseTab = (id: Tab) => {
    setParams(id === 'all' ? {} : { tab: id }, { replace: true });
    setShown(PAGE);
  };
  const tabs = TABS.filter((t) => (t.id !== 'mine' && t.id !== 'invites' && t.id !== 'requests') || signedIn)
    .filter((t) => t.id !== 'requests' || requests.length > 0 || tab === 'requests');
  const filtering = Boolean(deferred || type || topic);

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="spaces-header" photoLabel="Spaces header" eyebrow="Spaces" title="Spaces">
        Interest-based communities to connect, collaborate, learn, and create together.
      </PhotoHeader>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div role="group" aria-label="Space views" className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 sm:flex-wrap sm:overflow-visible">
            {tabs.map((t) => {
              const on = t.id === tab;
              const count = t.id === 'invites' ? invites.length : 0;
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => chooseTab(t.id)}
                  className={clsx('inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-[15px] transition',
                    on ? 'bg-gradient-to-b from-[#e8b94f] to-[#c9952f] font-semibold text-ink' : 'text-text hover:bg-surface-2')}>
                  <Icon name={t.icon} className="size-5 [stroke-width:1.45]" />{t.label}
                  {count > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-tungsten px-1.5 text-xs font-semibold text-ink">{count}<span className="sr-only"> waiting</span></span>}
                </button>
              );
            })}
          </div>

          {tab === 'invites' ? <InvitesList /> : tab === 'requests' ? <MyRequestsList requests={requests} /> : (
            <>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <label className="relative flex-1">
                  <span className="sr-only">Search Spaces</span>
                  <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
                  <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder="Search Spaces…"
                    className="w-full rounded-full border border-line bg-surface py-2.5 pl-11 pr-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={ids.type} className="sr-only">Type</label>
                  <select id={ids.type} value={type} onChange={(e) => { setType(e.target.value as typeof type); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                    {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                  <label htmlFor={ids.topic} className="sr-only">Topic</label>
                  <select id={ids.topic} value={topic} onChange={(e) => { setTopic(e.target.value); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                    <option value="">All Topics</option>
                    {topics.map((t) => <option key={t} value={t}>{t}</option>)}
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

              {tab === 'all' && !filtering && <FeaturedSpaces spaces={featured} />}

              <section aria-labelledby="spaces-list-title" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id="spaces-list-title" className="font-display text-2xl">{tab === 'mine' ? 'My Spaces' : tab === 'explore' ? 'Spaces to explore' : 'All Spaces'}</h2>
                  <div className="flex items-center gap-2">
                    <label htmlFor={ids.sort} className="text-sm text-text/85">Sort by</label>
                    <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                      <option value="active">Most active</option>
                      <option value="members">Most members</option>
                      <option value="newest">Newest</option>
                      <option value="name">Name A to Z</option>
                    </select>
                  </div>
                </div>
                {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                  <EmptyState level="h3" title={tab === 'mine' ? 'You haven’t joined a Space yet' : 'No Spaces match yet'}>
                    {tab === 'mine' ? 'Explore Spaces and join the ones that fit your work.' : 'Try another search, type or topic.'}
                  </EmptyState>
                ) : (
                  <>
                    <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4' : 'flex flex-col gap-3'}>
                      {results.slice(0, shown).map((s) => <SpaceCard key={s.id} space={s} layout={layout} featuredIds={featuredIds} />)}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p role="status" className="text-sm text-text/85">Showing {Math.min(shown, results.length)} of {results.length} {results.length === 1 ? 'Space' : 'Spaces'}</p>
                      {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>Load more</button>}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>

        <aside aria-label="Your Spaces" className="flex flex-col gap-5">
          <CreateSpaceButton />
          <MySpacesCard spaces={mySpaces} onViewAll={() => chooseTab('mine')} />
          <UpcomingSpaceEvents spaces={all} mine={mine} />
          <AboutSpaces />
        </aside>
      </div>
    </div>
  );
}
