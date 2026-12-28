import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getSpaces, isModuleOn, spaceMemberCount } from '@/core/api';
import { useSpaceText } from '@/features/spaces/greenRoomText';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getMySpaceInvites, getMySpaceRequests, getSpaceDirectory } from '@/core/spacesDir';
import type { Space } from '@/core/types';
import { EmptyState, Icon, Skeleton, ChipRow } from '@/design-system';
import { outlineButton, PhotoHeader } from '../kit';
import {
  AboutSpaces, CreateSpaceButton, FeaturedSpaces, InvitesList, MyRequestsList, MySpacesCard, SpaceCard, UpcomingSpaceEvents, type DirSpace,
} from '../spaces/SpacesParts';
import { fmtNumber, useT } from '@/core/i18n';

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
/** Tab labels are studioSpaces.json Page.tabs.<id>; type labels Page.types.<id or all>. */
const TABS: { id: Tab; icon: IconName }[] = [
  { id: 'all', icon: 'spaces' },
  { id: 'mine', icon: 'spark' },
  { id: 'explore', icon: 'users' },
  { id: 'invites', icon: 'link' },
  { id: 'requests', icon: 'list' },
];
type TypeFilter = '' | Space['visibility'] | 'green_rooms';
const TYPES: TypeFilter[] = ['', 'public', 'members', 'private'];
/** The Lounge and the Lab have their own places; this page lists the other Spaces. */
const listed = (s: Space) => s.id !== 'space-collective' && s.slug !== 'lounge' && s.slug !== 'lab';

export function StudioSpaces() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.some((x) => x.id === tabParam) ? tabParam : 'all';
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const [type, setType] = useState<TypeFilter>('');
  const [topic, setTopic] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<Sort>('active');
  const [shown, setShown] = useState(PAGE);
  const ids = { type: useId(), topic: useId(), sort: useId() };
  const signedIn = Boolean(viewer.member);
  const { t } = useT('studioSpaces');
  const text = useSpaceText();

  const { data: spaces, isLoading } = useQuery({ queryKey: ['spaces', account.id, version], placeholderData: keepAcrossVersions(['spaces', account.id, version]), queryFn: () => getSpaces(viewer) });
  const { data: dir = [] } = useQuery({ queryKey: ['space-directory', account.id, version], placeholderData: keepAcrossVersions(['space-directory', account.id, version]), queryFn: () => getSpaceDirectory(viewer) });
  const { data: invites = [] } = useQuery({ queryKey: ['my-space-invites', account.id, version], placeholderData: keepAcrossVersions(['my-space-invites', account.id, version]), queryFn: () => getMySpaceInvites(viewer), enabled: signedIn });
  const { data: requests = [] } = useQuery({ queryKey: ['space-requests-mine', account.id, version], placeholderData: keepAcrossVersions(['space-requests-mine', account.id, version]), queryFn: () => getMySpaceRequests(viewer), enabled: signedIn });

  const all: DirSpace[] = useMemo(() => {
    const byId = new Map(dir.map((d) => [d.id, d]));
    return (spaces ?? []).filter(listed).map((s) => ({ ...s, dir: byId.get(s.id) }));
  }, [spaces, dir]);
  const mine = useMemo(() => new Set(viewer.spaceIds), [viewer.spaceIds]);
  const hasGreenRooms = isModuleOn('green_rooms') && all.some((s) => s.greenRoom);
  const featured = useMemo(() => all.filter((s) => s.dir?.featuredRank != null).sort((a, b) => a.dir!.featuredRank! - b.dir!.featuredRank!), [all]);
  const featuredIds = featured.map((s) => s.id);
  const topics = useMemo(() => [...new Set(all.flatMap((s) => s.dir?.topics ?? []))].sort((a, b) => a.localeCompare(b)), [all]);

  const results = useMemo(() => {
    const base = all.filter((s) => (tab === 'mine' ? mine.has(s.id) : tab === 'explore' ? !mine.has(s.id) : true)
      // Green Rooms (switch green_rooms) are grouped under their own Type, Green Rooms.
      && (!type || (type === 'green_rooms' ? Boolean(s.greenRoom) : s.visibility === type))
      && (!topic || (s.dir?.topics ?? []).includes(topic))
      && (!deferred || [s.name, text.title(s), s.tagline, ...(s.dir?.topics ?? [])].some((x) => x.toLowerCase().includes(deferred))));
    const by: Record<Sort, (a: DirSpace, b: DirSpace) => number> = {
      active: (a, b) => (b.dir?.activeScore ?? 0) - (a.dir?.activeScore ?? 0) || spaceMemberCount(b) - spaceMemberCount(a),
      members: (a, b) => spaceMemberCount(b) - spaceMemberCount(a),
      newest: (a, b) => all.indexOf(b) - all.indexOf(a),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...base].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [all, tab, mine, type, topic, deferred, sort, text]);
  const mySpaces = useMemo(() => all.filter((s) => mine.has(s.id)).sort((a, b) => Number(Boolean(b.dir?.hasNew)) - Number(Boolean(a.dir?.hasNew))), [all, mine]);

  const chooseTab = (id: Tab) => {
    setParams(id === 'all' ? {} : { tab: id }, { replace: true });
    setShown(PAGE);
  };
  const tabs = TABS.filter((x) => (x.id !== 'mine' && x.id !== 'invites' && x.id !== 'requests') || signedIn)
    .filter((x) => x.id !== 'requests' || requests.length > 0 || tab === 'requests');
  const filtering = Boolean(deferred || type || topic);

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="spaces-header" photoLabel={t('Page.photoLabel')} eyebrow={t('Page.title')} title={t('Page.title')}>
        {t('Page.intro')}
      </PhotoHeader>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <ChipRow label={t('Page.views')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
            {tabs.map((x) => {
              const on = x.id === tab;
              const count = x.id === 'invites' ? invites.length : 0;
              return (
                <button key={x.id} type="button" aria-pressed={on} onClick={() => chooseTab(x.id)}
                  className={clsx('inline-flex min-w-0 items-center gap-2 text-start rounded-lg px-4 py-2.5 text-[15px] transition',
                    on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}>
                  <Icon name={x.icon} className="size-5 shrink-0 [stroke-width:1.45]" /><span className="min-w-0 break-words">{t(`Page.tabs.${x.id}`)}</span>
                  {count > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-tungsten px-1.5 text-xs font-semibold text-ink">{fmtNumber(count)}<span className="sr-only">{t('Page.waiting')}</span></span>}
                </button>
              );
            })}
          </ChipRow>

          {tab === 'invites' ? <InvitesList /> : tab === 'requests' ? <MyRequestsList requests={requests} /> : (
            <>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <label className="relative flex-1">
                  <span className="sr-only">{t('Page.search')}</span>
                  <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
                  <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder={t('Page.searchPlaceholder')}
                    className="w-full rounded-full border border-line bg-surface py-2.5 ps-11 pe-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={ids.type} className="sr-only">{t('Page.type')}</label>
                  <select id={ids.type} value={type} onChange={(e) => { setType(e.target.value as typeof type); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                    {(hasGreenRooms ? [...TYPES, 'green_rooms' as const] : TYPES).map((v) => <option key={v} value={v}>{t(`Page.types.${v || 'all'}`)}</option>)}
                  </select>
                  <label htmlFor={ids.topic} className="sr-only">{t('Page.topic')}</label>
                  <select id={ids.topic} value={topic} onChange={(e) => { setTopic(e.target.value); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                    <option value="">{t('Page.allTopics')}</option>
                    {topics.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <div role="group" aria-label={t('Page.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['grid', 'list'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Page.grid') : t('Page.list')} onClick={() => setLayout(l)}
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
                  <h2 id="spaces-list-title" className="font-display text-2xl">{tab === 'mine' ? t('Page.mine') : tab === 'explore' ? t('Page.explore') : t('Page.all')}</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={ids.sort} className="text-sm text-text/85">{t('Page.sortBy')}</label>
                    <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                      <option value="active">{t('Page.active')}</option>
                      <option value="members">{t('Page.members')}</option>
                      <option value="newest">{t('Page.newest')}</option>
                      <option value="name">{t('Page.name')}</option>
                    </select>
                  </div>
                </div>
                {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                  <EmptyState level="h3" title={tab === 'mine' ? t('Page.noneMine') : t('Page.noMatch')}>
                    {tab === 'mine' ? t('Page.noneMineBody') : t('Page.noMatchBody')}
                  </EmptyState>
                ) : (
                  <>
                    <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4' : 'flex flex-col gap-3'}>
                      {results.slice(0, shown).map((s) => <SpaceCard key={s.id} space={s} layout={layout} featuredIds={featuredIds} />)}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p role="status" className="text-sm text-text/85">{t('Page.showing', { shown: Math.min(shown, results.length), count: results.length })}</p>
                      {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>{t('Page.loadMore')}</button>}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>

        <aside aria-label={t('Page.aside')} className="flex flex-col gap-5">
          <CreateSpaceButton />
          <MySpacesCard spaces={mySpaces} onViewAll={() => chooseTab('mine')} />
          <UpcomingSpaceEvents spaces={all} mine={mine} />
          <AboutSpaces />
        </aside>
      </div>
    </div>
  );
}
