import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getCommunityStats, getMembers } from '@/core/api';
import { SavedMemberRows } from '../members/SavedMembers';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { membersNear } from '@/core/community';
import { getMyAvailability, getSavedMembers, getSpotlight, saveMyAvailability } from '@/core/directory';
import { SKILL_GROUPS } from '@/core/profile/skills';
import { categories, departments, roles } from '@/core/taxonomy';
import { groupRoleIds, MEMBER_GROUPS, memberGroup } from '@/core/taxonomy/groups';
import { AVAILABILITY_LABELS, type Member, type MemberAvailability } from '@/core/types';
import { EmptyState, Icon, inputClass } from '@/design-system';
import { goldButton, outlineButton, PhotoHeader, SectionTitle, StudioCard } from '../kit';
import { availabilityText, MemberCard, MemberCardSkeletons, MemberSpotlight, PeopleNearYou, StatsRow } from '../members/MembersParts';
import { filterDirectory, LOCAL_DIRECTORY_MAX } from '../members/localMembers';
import { fmtNumber, useT } from '@/core/i18n';

const PAGE = 12;
type Sort = 'active' | 'newest' | 'name';
type IconName = Parameters<typeof Icon>[0]['name'];
const TAB_ICONS: Record<string, IconName> = { all: 'members', actors: 'masks', 'above-the-line': 'chair', 'below-the-line': 'clapper', location: 'globe', spotlight: 'spark' };
const cityOf = (location: string) => location.split(',')[0]?.trim() ?? '';
/** How long typing pauses before a big directory (one the page doesn't filter itself) asks the server. */
const SEARCH_PAUSE_MS = 250;

function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

interface Filters { scope: string; location: string; skill: string; availability: '' | MemberAvailability }
const EMPTY: Filters = { scope: '', location: '', skill: '', availability: '' };

/** Members can say whether they're looking for work (Joey, 2026-11-16); it shows on their card. */
function MyAvailability() {
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const id = useId();
  const { data: mine } = useQuery({ queryKey: ['my-availability', account.id], queryFn: () => getMyAvailability(viewer), enabled: Boolean(viewer.member) });
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioMembers');
  const save = useMutation({
    mutationFn: (v: MemberAvailability | null) => saveMyAvailability(viewer, v),
    onSuccess: async (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('Parts.failed'));
      setError(null);
      await qc.invalidateQueries();
    },
  });
  if (!viewer.member || viewer.member.isAi) return null;
  return (
    <StudioCard as="div" className="flex flex-col gap-2 p-4">
      <label htmlFor={id} className="text-sm font-medium">{t('Page.availability')}</label>
      <select id={id} value={mine ?? ''} disabled={save.isPending} onChange={(e) => save.mutate((e.target.value || null) as MemberAvailability | null)} className={inputClass}>
        <option value="">{t('Page.notShown')}</option>
        {(Object.keys(AVAILABILITY_LABELS) as MemberAvailability[]).map((v) => <option key={v} value={v}>{availabilityText(v)}</option>)}
      </select>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </StudioCard>
  );
}

function FilterPanel({ value, onApply, onReset, cities }: { value: Filters; onApply: (f: Filters) => void; onReset: () => void; cities: string[] }) {
  const [draft, setDraft] = useState<Filters>(value);
  const ids = { scope: useId(), location: useId(), skill: useId(), availability: useId() };
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const { t } = useT('studioMembers');
  const row = 'flex flex-col gap-1.5 border-b border-line pb-3';
  const label = 'flex items-center gap-2 text-sm font-medium';
  return (
    <form
      aria-labelledby="members-filter-title"
      className="studio-card flex flex-col gap-3 rounded-xl border border-line bg-surface p-5"
      onSubmit={(e) => { e.preventDefault(); onApply(draft); }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="members-filter-title" className="font-display text-[1.6rem] leading-tight">{t('Page.filterTitle')}</h2>
        <button type="button" className="text-sm font-medium text-tungsten hover:underline" onClick={() => { setDraft(EMPTY); onReset(); }}>{t('Page.reset')}</button>
      </div>
      <div className={row}>
        <label htmlFor={ids.scope} className={label}><Icon name="members" className="size-5 shrink-0 text-tungsten" />{t('Page.roleDept')}</label>
        <select id={ids.scope} value={draft.scope} onChange={(e) => set('scope', e.target.value)} className={inputClass}>
          <option value="">{t('Page.anyRole')}</option>
          <optgroup label={t('Page.departments')}>{departments.map((d) => <option key={d.id} value={`dept:${d.id}`}>{d.label}</option>)}</optgroup>
          {categories.map((c) => (
            <optgroup key={c.id} label={t('Page.categoryRoles', { category: c.label })}>
              {roles.filter((r) => r.active && r.categoryId === c.id).map((r) => <option key={r.id} value={`role:${r.id}`}>{r.label}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <div className={row}>
        <label htmlFor={ids.location} className={label}><Icon name="globe" className="size-5 shrink-0 text-tungsten" />{t('Page.location')}</label>
        <input id={ids.location} list={`${ids.location}-list`} value={draft.location} onChange={(e) => set('location', e.target.value)} placeholder={t('Page.anyLocation')} className={inputClass} />
        <datalist id={`${ids.location}-list`}>{cities.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className={row}>
        <label htmlFor={ids.skill} className={label}><Icon name="spaces" className="size-5 shrink-0 text-tungsten" />{t('Page.skills')}</label>
        <input id={ids.skill} list={`${ids.skill}-list`} value={draft.skill} onChange={(e) => set('skill', e.target.value)} placeholder={t('Page.anySkill')} className={inputClass} />
        <datalist id={`${ids.skill}-list`}>{SKILL_GROUPS.flatMap((g) => g.skills).map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      <div className={row}>
        <label htmlFor={ids.availability} className={label}><Icon name="saved" className="size-5 shrink-0 text-tungsten" />{t('Page.availabilityFilter')}</label>
        <select id={ids.availability} value={draft.availability} onChange={(e) => set('availability', e.target.value as Filters['availability'])} className={inputClass}>
          <option value="">{t('Page.anyone')}</option>
          {(Object.keys(AVAILABILITY_LABELS) as MemberAvailability[]).map((v) => <option key={v} value={v}>{availabilityText(v)}</option>)}
        </select>
      </div>
      <button type="submit" className={clsx(outlineButton, 'w-full')}>{t('Page.apply')}</button>
    </form>
  );
}

/**
 * Members in the Studio layout (Joey's mockup, 2026-11-16, with his yes to every default): a photo header, people
 * group tabs, live stats (small counts hidden), search, sort, grid or list, Load more, and a right column with
 * filters, People Near You and the staff-picked Member Spotlight. Connect arrives with Connections; until then each
 * card offers View profile. The directory is for members.
 */
export function StudioMembers() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const group = memberGroup(params.get('group'));
  const partId = group?.parts.find((p) => p.id === params.get('part'))?.id ?? null;
  const byLocation = params.get('tab') === 'location';
  // Spotlight tab (Joey, 2026-11-16: "lets add a Spotlight Option here"): only the members the team spotlights.
  const bySpotlight = params.get('tab') === 'spotlight';
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [sort, setSort] = useState<Sort>('active');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [filters, setFilters] = useState<Filters>({ ...EMPTY, skill: params.get('skill') ?? '', location: params.get('location') ?? '' });
  const [shown, setShown] = useState(PAGE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A role or city link on a member card (switch member_card_links) opens this page with ?role= or ?location=, also while
  // it's already open: the link's choice replaces the filter's.
  const roleLink = params.get('role'), locationLink = params.get('location');
  useEffect(() => {
    if (roleLink === null && locationLink === null) return;
    setFilters((f) => ({ ...f, ...(roleLink !== null ? { scope: '' } : {}), ...(locationLink !== null ? { location: locationLink } : {}) }));
    setShown(PAGE);
  }, [roleLink, locationLink]);
  // The filter panel takes over from a card link's ?role= / ?location=, so they don't keep filtering on top of it (code check L3).
  const dropLinkParams = () => {
    if (roleLink === null && locationLink === null) return;
    const next = new URLSearchParams(params);
    next.delete('role'); next.delete('location');
    setParams(next, { replace: true });
  };
  const sortId = useId();
  const settledQuery = useSettled(query, SEARCH_PAUSE_MS);
  const signedIn = Boolean(viewer.member);
  const { t } = useT('studioMembers');
  const groupLabel = (g: { id: string; label: string }) => t(`studio:Nav.${g.id}`, { defaultValue: g.label });

  const roleParam = roles.find((r) => r.id === params.get('role'))?.id;
  const scopeRole = filters.scope.startsWith('role:') ? filters.scope.slice(5) : roleParam ?? null;
  const scopeDept = filters.scope.startsWith('dept:') ? filters.scope.slice(5) : null;
  // Memoised on the group and part, so the filtered list below only changes when they do.
  const roleIds = useMemo(() => (group ? groupRoleIds(group.id, partId) : null), [group, partId]);
  const skill = filters.skill.trim() || null;
  // The whole directory, loaded once. Tabs, parts, search and filters are worked out from it in the browser, so they
  // show at once instead of fetching the directory again and showing a blank box (Joey, 2026-11-28).
  const { data: everyone = [], isLoading: everyoneLoading, isSuccess: everyoneLoaded } = useQuery({ queryKey: ['studio-members', 'all', version, account.id], queryFn: () => getMembers({}, viewer), enabled: signedIn });
  const local = everyoneLoaded && everyone.length < LOCAL_DIRECTORY_MAX;
  const localResults = useMemo(() => (local ? filterDirectory(everyone, { query, roleId: scopeRole, departmentId: scopeDept, skill, roleIds }) : null),
    [local, everyone, query, scopeRole, scopeDept, skill, roleIds]);
  // A directory too big to filter here asks the server, once typing pauses, and keeps the last results showing meanwhile.
  const apiFilters = { query: settledQuery, roleId: scopeRole, departmentId: scopeDept, skill, roleIds };
  const { data: served, isLoading: servedLoading } = useQuery({ queryKey: ['studio-members', apiFilters, version, account.id], queryFn: () => getMembers(apiFilters, viewer),
    enabled: signedIn && everyoneLoaded && !local, placeholderData: keepPreviousData });
  const data = localResults ?? served;
  const isLoading = everyoneLoading || (!local && everyoneLoaded && servedLoading);
  const { data: stats } = useQuery({ queryKey: ['community-stats', version], queryFn: () => getCommunityStats() });
  const { data: saved = [] } = useQuery({ queryKey: ['saved-members', account.id, version], queryFn: () => getSavedMembers(viewer), enabled: signedIn });
  const { data: spotlight = [] } = useQuery({ queryKey: ['member-spotlight', account.id, version], queryFn: () => getSpotlight(viewer), enabled: signedIn });
  const { data: near = [] } = useQuery({ queryKey: ['near', account.id], queryFn: () => membersNear(viewer), enabled: signedIn });

  const all = data ?? [];
  const loc = filters.location.trim().toLowerCase();
  const results = useMemo(() => {
    const picked = new Set(spotlight.map((p) => p.memberId));
    const list = all.filter((m) => (!m.isAi || m.isDemo)
      && (!bySpotlight || picked.has(m.id))
      && (!loc || m.location.toLowerCase().includes(loc))
      && (!filters.availability || m.availability === filters.availability));
    const by: Record<Sort, (a: Member, b: Member) => number> = {
      active: (a, b) => (b.activeScore ?? 0) - (a.activeScore ?? 0) || a.displayName.localeCompare(b.displayName),
      newest: (a, b) => b.joinedYear - a.joinedYear || a.displayName.localeCompare(b.displayName),
      name: (a, b) => a.displayName.localeCompare(b.displayName),
    };
    return [...list].sort(by[sort]);
  }, [all, loc, filters.availability, sort, bySpotlight, spotlight]);
  const cities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of everyone) { const c = cityOf(m.location); if (c) counts.set(c, (counts.get(c) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [everyone]);
  const savedSet = new Set(saved);
  const spotSet = new Set(spotlight.map((p) => p.memberId));

  const chooseTab = (id: string) => {
    const next = new URLSearchParams();
    if (id === 'location' || id === 'spotlight') next.set('tab', id);
    else if (id !== 'all') next.set('group', id);
    setParams(next, { replace: true });
    setShown(PAGE);
  };
  const choosePart = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('part', id); else next.delete('part');
    setParams(next, { replace: true });
    setShown(PAGE);
  };
  const currentTab = byLocation ? 'location' : bySpotlight ? 'spotlight' : group?.id ?? 'all';
  const tabs = [{ id: 'all', label: t('Page.tabs.all') }, ...MEMBER_GROUPS.map((g) => ({ id: g.id, label: groupLabel(g) })), { id: 'location', label: t('Page.tabs.location') }, { id: 'spotlight', label: t('Page.tabs.spotlight') }];

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="members-header" photoLabel={t('Page.photoLabel')} eyebrow={t('Page.title')} title={t('Page.title')}
        actions={!signedIn ? <Link to="/join" className={goldButton}>{t('Page.joinFree')}</Link> : undefined}>
        {t('Page.intro')}
      </PhotoHeader>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div role="group" aria-label={t('Page.groups')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
            {tabs.map((x) => {
              const on = x.id === currentTab;
              return (
                <button key={x.id} type="button" aria-pressed={on} onClick={() => chooseTab(x.id)}
                  className={clsx('inline-flex min-w-0 items-center gap-2 text-start rounded-lg px-4 py-2.5 text-[15px] transition',
                    on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}>
                  <Icon name={TAB_ICONS[x.id] ?? 'members'} className="size-5 shrink-0 [stroke-width:1.45]" /><span className="min-w-0 break-words">{x.label}</span>
                </button>
              );
            })}
          </div>

          {stats && <StatsRow stats={stats} />}

          {!signedIn ? (
            <EmptyState title={t('Page.membersOnly')}>{t('Page.membersOnlyBody')}</EmptyState>
          ) : (
            <section aria-labelledby="members-list-title" className="flex flex-col gap-4">
              <h2 id="members-list-title" className="sr-only">{group ? groupLabel(group) : byLocation ? t('Page.byLocation') : bySpotlight ? t('Page.spotlightMembers') : t('Page.allMembers')}</h2>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <label className="relative flex-1">
                  <span className="sr-only">{t('Page.search')}</span>
                  <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
                  <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }}
                    placeholder={t('Page.searchPlaceholder')}
                    className="w-full rounded-full border border-line bg-surface py-2.5 ps-11 pe-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={sortId} className="text-sm text-text/85">{t('Page.sortBy')}</label>
                  <select id={sortId} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                    <option value="active">{t('Page.active')}</option>
                    <option value="newest">{t('Page.newest')}</option>
                    <option value="name">{t('Page.name')}</option>
                  </select>
                  <div role="group" aria-label={t('Page.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['grid', 'list'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Page.grid') : t('Page.list')} onClick={() => setLayout(l)}
                        className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                        <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                      </button>
                    ))}
                  </div>
                  <button type="button" className="rounded-lg border border-line bg-surface px-3 py-2 text-sm xl:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>{t('Page.filters')}</button>
                </div>
              </div>

              {group && (
                <div role="group" aria-label={t('Page.partsOf', { group: groupLabel(group) })} className="flex flex-wrap gap-2">
                  {[{ id: null as string | null, label: t('Page.allGroup', { group: groupLabel(group) }) }, ...group.parts.map((p) => ({ id: p.id as string | null, label: t(`parts.${group.id}.${p.id}`, { defaultValue: p.label }) }))].map((p) => (
                    <button key={p.id ?? 'all'} type="button" aria-pressed={partId === p.id} onClick={() => choosePart(p.id)}
                      className={clsx('rounded-full border px-3 py-1.5 text-sm transition', partId === p.id ? 'border-tungsten bg-tungsten/15 text-tungsten' : 'border-line text-text hover:border-tungsten/60')}>
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              {byLocation && cities.length > 0 && (
                <div role="group" aria-label={t('Page.cities')} className="flex flex-wrap gap-2">
                  {cities.slice(0, 24).map(([c, n]) => {
                    const on = loc === c.toLowerCase();
                    return (
                      <button key={c} type="button" aria-pressed={on} onClick={() => { setFilters((f) => ({ ...f, location: on ? '' : c })); setShown(PAGE); }}
                        className={clsx('rounded-full border px-3 py-1.5 text-sm transition', on ? 'border-tungsten bg-tungsten/15 text-tungsten' : 'border-line text-text hover:border-tungsten/60')}>
                        {c} <span className="text-text/85">({fmtNumber(n)})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {isLoading ? <MemberCardSkeletons layout={layout} /> : results.length === 0 ? (
                bySpotlight
                  ? <EmptyState level="h3" title={t('Page.noSpotlight')}>{t('Page.noSpotlightBody')}</EmptyState>
                  : <EmptyState level="h3" title={t('Page.noMatch')}>{t('Page.noMatchBody')}</EmptyState>
              ) : (
                <>
                  <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4' : 'flex flex-col gap-3'}>
                    {results.slice(0, shown).map((m) => <MemberCard key={m.id} member={m} saved={savedSet.has(m.id)} inSpotlight={spotSet.has(m.id)} layout={layout} />)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p role="status" className="text-sm text-text/85">{t('Page.showing', { shown: Math.min(shown, results.length), count: results.length })}</p>
                    {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>{t('Page.loadMore')}</button>}
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        {signedIn && (
          <aside aria-label={t('Page.find')} className={clsx('flex-col gap-5', filtersOpen ? 'flex' : 'hidden xl:flex')}>
            <FilterPanel value={filters} cities={cities.map(([c]) => c)} onApply={(f) => { dropLinkParams(); setFilters(f); setShown(PAGE); }} onReset={() => { dropLinkParams(); setFilters(EMPTY); setShown(PAGE); }} />
            <MyAvailability />
            {near.length > 0 && <PeopleNearYou people={near} myCity={viewer.member?.location ?? ''} />}
            <MemberSpotlight picks={spotlight} members={everyone} />
            {saved.length > 0 && (
              <StudioCard aria-labelledby="members-saved" className="flex flex-col gap-3 p-5">
                <SectionTitle id="members-saved">{t('Page.saved')}</SectionTitle>
                <SavedMemberRows members={saved.map((id) => everyone.find((m) => m.id === id)).filter((m): m is Member => Boolean(m)).slice(0, 8)} />
                {saved.length > 8 && <Link to="/saved" className="text-sm text-tungsten hover:underline">{t('Page.seeAllSaved', { count: saved.length })}</Link>}
              </StudioCard>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
