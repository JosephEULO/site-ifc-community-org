import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { getProjects } from '@/core/api';
import {
  callRoles, COLLAB_IS_DEMO, EMPTY_CASTING_FILTERS, filterCalls, listCastingCalls, postingAccess, PRODUCTION_LABELS, sortListings, UNION_LABELS,
  type CastingCall, type CastingFilters, type CastingTab, type ListingSort, type ProductionType, type UnionStatus,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { ProjectPreview } from '@/core/types';
import { EmptyState, Icon, MockBadge, Skeleton } from '@/design-system';
import { CastingCallForm } from '@/features/collab/CastingCallForm';
import { CastingAlertsLink, MyAuditionsLink, castingAlertsOn } from '@/features/auditions/MyAuditions';
import { auditionTrackerOn } from '@/core/auditions';
import { goldButton, outlineButton, PhotoHeader, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { productionText, roleKindText, unionText } from './labels';
import { Trans, t as tr, useT } from '@/core/i18n';
import { ClosingSoonCard, DeadlinePill, MyApplicationsCard, MyPostingsCard, PillTabs, PostCard, SaveListingButton, SearchBox, selectClass, useSavedListings } from './parts';

const PAGE = 9;
const city = (location: string) => location.split(',').slice(-1)[0]?.trim() ?? '';

/** "Non-union · 2 roles · NJ", as on the mockup's casting card. */
export function castingLine(c: CastingCall): string {
  const n = callRoles(c).length;
  return [c.unionStatus ? unionText(c.unionStatus) : null, n > 1 ? tr('studioOpportunities:Casting.roles', { count: n }) : callRoles(c)[0]?.name, c.remote ? tr('studioOpportunities:Common.remote') : city(c.location)].filter(Boolean).join(' • ');
}

function CallPhoto({ call, project, className }: { call: CastingCall; project?: ProjectPreview; className?: string }) {
  const photo = photoOr(project?.still, useStudioPhoto(poolPhoto('casting', call.id)));
  return <PhotoImg photo={photo} className={className} />;
}

/** One casting call as a card: picture, roles, pay, the deadline and a bookmark. */
export function CastingCard({ call: c, project, saved, layout = 'grid' }: { call: CastingCall; project?: ProjectPreview; saved: boolean; layout?: 'grid' | 'list' }) {
  const roles = callRoles(c);
  const { t } = useT('studioOpportunities');
  const kinds = [...new Set(roles.map((r) => r.kind).filter((k): k is NonNullable<typeof k> => Boolean(k)))];
  const pills = (
    <div className="flex flex-wrap gap-1.5">
      {c.productionType && <Pill tone="violet">{productionText(c.productionType)}</Pill>}
      {kinds.slice(0, 3).map((k) => <Pill key={k} tone="gold">{roleKindText(k)}</Pill>)}
      <DeadlinePill applyBy={c.applyBy} />
    </div>
  );
  const pay = <p className="text-sm text-text/85"><span className={c.paid ? 'font-medium text-success' : ''}>{c.paid ? c.pay : t('Common.unpaid')}</span>{c.shootDates ? ` · ${c.shootDates}` : ''}</p>;
  if (layout === 'list') {
    return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3">
        <Link to={`/casting/${c.id}`} className="block h-20 w-32 shrink-0 overflow-hidden rounded-lg" tabIndex={-1} aria-hidden><CallPhoto call={c} project={project} /></Link>
        <div className="min-w-[12rem] flex-1 basis-56">
          <h3 className="break-words text-lg font-medium leading-tight"><Link to={`/casting/${c.id}`} className="hover:text-tungsten">{c.title}</Link></h3>
          <p className="break-words text-sm text-text/85">{castingLine(c)}</p>
          {pay}
        </div>
        <div className="hidden lg:block">{pills}</div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Link to={`/casting/${c.id}`} className={clsx(smallOutline, 'px-4')}>{t('Casting.viewRoles')}<span className="sr-only">: {c.title}</span></Link>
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
        <span className="absolute end-2 top-2 z-10"><SaveListingButton target={{ castingCallId: c.id }} saved={saved} title={c.title} /></span>
        <div className="absolute inset-x-3 bottom-2">
          <p className="studio-eyebrow text-[11px]">{t('Casting.eyebrow')}</p>
          <h3 className="line-clamp-2 text-lg font-medium leading-tight"><Link to={`/casting/${c.id}`} className="after:absolute after:inset-0 hover:text-tungsten">{c.title}</Link></h3>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <p className="text-sm text-text/85">{castingLine(c)}</p>
        {pay}
        {pills}
        {project && <p className="mt-auto break-words text-xs text-text/85">{t('Casting.for', { title: project.title })}</p>}
      </div>
    </li>
  );
}

/** Staff-picked calls, wide, above the list (the Spotlight). */
function Spotlight({ calls, projects }: { calls: CastingCall[]; projects: ProjectPreview[] }) {
  const { t } = useT('studioOpportunities');
  if (!calls.length) return null;
  return (
    <section aria-labelledby="casting-spotlight" className="flex flex-col gap-3">
      <SectionTitle id="casting-spotlight">{t('Casting.spotlightTitle')}</SectionTitle>
      <ul className="grid gap-4 md:grid-cols-2">
        {calls.slice(0, 2).map((c) => {
          const project = projects.find((p) => p.id === c.projectId);
          return (
            <li key={c.id} className="relative isolate flex min-h-48 overflow-hidden rounded-xl border border-tungsten/70">
              <div className="absolute inset-0 -z-10"><CallPhoto call={c} project={project} /></div>
              <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/75 to-transparent" />
              <div className="flex max-w-sm flex-col justify-end gap-2 p-5">
                <Pill tone="goldSolid" className="self-start">{t('Common.spotlight')}</Pill>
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
 * Collective+ Creator and up post; Collective+ Talent and up apply. A switch in Admin, Modules turns the whole page off.
 */
export function StudioCasting() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const access = postingAccess(viewer);
  const { t } = useT('studioOpportunities');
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
    { id: 'all' as const, label: t('Casting.tabs.all'), icon: 'casting' as const },
    { id: 'lead' as const, label: t('Casting.tabs.lead'), icon: 'masks' as const },
    { id: 'supporting' as const, label: t('Casting.tabs.supporting'), icon: 'members' as const },
    { id: 'background' as const, label: t('Casting.tabs.background'), icon: 'users' as const },
    { id: 'voice' as const, label: t('Casting.tabs.voice'), icon: 'mic' as const },
    ...(signedIn ? [{ id: 'saved' as const, label: t('Casting.tabs.saved'), icon: 'saved' as const, count: savedCount }] : []),
    ...(access.canPostCasting ? [{ id: 'mine' as const, label: t('Casting.tabs.mine'), icon: 'film' as const }] : []),
  ];
  const filtered = Boolean(filters.query || filters.union || filters.production || filters.pay || filters.remote);

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="casting-header" photoLabel={t('Casting.photoLabel')} eyebrow={t('Casting.title')} title={t('Casting.title')}
        actions={!signedIn ? <Link to="/join" className={goldButton}>{t('Common.joinFree')}</Link> : COLLAB_IS_DEMO || auditionTrackerOn() || castingAlertsOn() ? <>{COLLAB_IS_DEMO && <MockBadge>{t('Casting.sample')}</MockBadge>}<MyAuditionsLink /><CastingAlertsLink /></> : undefined}>
        {t('Casting.intro')}
      </PhotoHeader>

      {!signedIn ? (
        <EmptyState title={t('Casting.membersOnly')}>{t('Casting.membersOnlyBody')}</EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <PillTabs tabs={tabs} current={tab} onChange={(id) => { setTab(id); setShown(PAGE); }} label={t('Casting.kinds')} />

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <SearchBox value={filters.query} onChange={(v) => set('query', v)} label={t('Casting.search')} placeholder={t('Casting.searchPlaceholder')} />
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={ids.sort} className="text-sm text-text/85">{t('Common.sortBy')}</label>
                  <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as ListingSort)} className={selectClass}>
                    <option value="newest">{t('Common.newest')}</option>
                    <option value="closing">{t('Common.closingSoon')}</option>
                  </select>
                  <div role="group" aria-label={t('Common.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                    {(['grid', 'list'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Common.grid') : t('Common.list')} onClick={() => setLayout(l)}
                        className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                        <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.union} className="sr-only">{t('Common.union')}</label>
                <select id={ids.union} value={filters.union} onChange={(e) => set('union', e.target.value as '' | UnionStatus)} className={selectClass}>
                  <option value="">{t('Common.anyUnion')}</option>
                  {(Object.keys(UNION_LABELS) as UnionStatus[]).filter((v) => v !== 'either').map((v) => <option key={v} value={v}>{unionText(v)}</option>)}
                </select>
                <label htmlFor={ids.production} className="sr-only">{t('Casting.production')}</label>
                <select id={ids.production} value={filters.production} onChange={(e) => set('production', e.target.value as '' | ProductionType)} className={selectClass}>
                  <option value="">{t('Casting.anyProduction')}</option>
                  {(Object.keys(PRODUCTION_LABELS) as ProductionType[]).map((v) => <option key={v} value={v}>{productionText(v)}</option>)}
                </select>
                <label htmlFor={ids.pay} className="sr-only">{t('Casting.pay')}</label>
                <select id={ids.pay} value={filters.pay} onChange={(e) => set('pay', e.target.value as CastingFilters['pay'])} className={selectClass}>
                  <option value="">{t('Casting.paidOrUnpaid')}</option>
                  <option value="paid">{t('Casting.paidOnly')}</option>
                  <option value="unpaid">{t('Casting.unpaidOnly')}</option>
                </select>
                <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                  <input type="checkbox" checked={filters.remote} onChange={(e) => set('remote', e.target.checked)} />{t('Common.remote')}
                </label>
                {filtered && <button type="button" className="text-sm font-medium text-tungsten hover:underline" onClick={() => { setFilters(EMPTY_CASTING_FILTERS); setShown(PAGE); }}>{t('Common.reset')}</button>}
              </div>
            </div>

            {tab === 'all' && !filtered && <Spotlight calls={spotlight} projects={projects} />}

            <section aria-labelledby="casting-list-title" className="flex flex-col gap-4">
              <SectionTitle id="casting-list-title">{tab === 'all' ? t('Casting.open') : tabs.find((x) => x.id === tab)?.label}</SectionTitle>
              {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
                <EmptyState level="h3" title={tab === 'saved' ? t('Common.nothingSaved') : tab === 'mine' ? t('Casting.noneMine') : t('Casting.noMatch')}>
                  {tab === 'saved' ? t('Casting.savedBody') : tab === 'mine' ? t('Common.postOne') : t('Casting.noMatchBody')}
                </EmptyState>
              ) : (
                <>
                  <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-3'}>
                    {results.slice(0, shown).map((c) => <CastingCard key={c.id} call={c} project={projects.find((p) => p.id === c.projectId)} saved={saved.has(`casting:${c.id}`)} layout={layout} />)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p role="status" className="text-sm text-text/85">{t('Casting.showing', { shown: Math.min(shown, results.length), count: results.length })}</p>
                    {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>{t('Common.loadMore')}</button>}
                  </div>
                </>
              )}
            </section>
          </div>

          <aside aria-label={t('Casting.aside')} className="flex flex-col gap-5">
            <PostCard can={access.canPostCasting} label={t('Casting.post')} note={t('Casting.postNote')} onPost={() => setPosting(true)}
              upgrade={access.canApplyCasting ? t('Casting.upgradePost') : t('Casting.upgradeApply')} />
            <MyApplicationsCard kind="casting" title={t('Common.myApplications')} />
            <MyPostingsCard kind="casting" title={t('Casting.mine')} />
            <ClosingSoonCard items={calls} kind="casting" title={t('Common.closingSoonTitle')} />
            <StudioCard aria-labelledby="casting-about" className="flex flex-col gap-2 p-5 text-sm text-text/85">
              <SectionTitle id="casting-about">{t('Casting.about')}</SectionTitle>
              <p>{t('Casting.aboutLine')}</p>
              <p><Trans t={t} i18nKey="Casting.aboutTalent" components={{ a: <Link to="/talent" className="text-tungsten hover:underline" /> }} /></p>
            </StudioCard>
          </aside>
        </div>
      )}
      {posting && <CastingCallForm onClose={() => setPosting(false)} />}
    </div>
  );
}
