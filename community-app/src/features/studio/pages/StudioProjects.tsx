import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getProjects } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { castNeeded, listCastingCalls } from '@/core/collab';
import { canModerate } from '@/core/permissions';
import { FORMATS, getProjectAllowance, getProjectDirectory, NEEDS, type NeedKey, type StageKey } from '@/core/projectsDir';
import { EmptyState, Icon, Skeleton, ChipRow } from '@/design-system';
import { outlineButton, PhotoHeader } from '../kit';
import {
  CreateProjectButton, FeaturedProjects, MyProjectsCard, OpportunitiesCard, ProjectDialog, ProjectItem, ProjectSpotlight, projectPath, type DirProject,
} from '../projects/ProjectsParts';
import { formatText, needText } from '../terms';
import { Trans, useT } from '@/core/i18n';
import { detailsOf, monthText, payTypeText, projectDetailsOn } from '../../projects/ProjectDetails';
import { PAY_TYPES, type ProjectPayType } from '@/core/projectsDir';

/**
 * Projects in the Studio layout (Joey's mockup 08, 2026-11-16, his yes to the defaults): the photo header, tabs by
 * stage (Pre-Production sits with In Development), search with genre, format and place filters, the staff-picked
 * Featured Projects, Browse Projects as rows or cards with Load more, and the side column with Create a Project
 * (Collective+ Creator and up, and staff), My Projects, Collaboration Opportunities and the Project Spotlight.
 */
type Tab = 'all' | 'development' | 'production' | 'post_production' | 'completed' | 'saved';
type Sort = 'recent' | 'interested' | 'title';
type IconName = Parameters<typeof Icon>[0]['name'];
const PAGE = 8;
/** Tab labels are studioProjects.json Page.tabs.<id>. */
const TABS: { id: Tab; icon: IconName; stages?: StageKey[] }[] = [
  { id: 'all', icon: 'spaces' },
  { id: 'development', icon: 'spark', stages: ['development', 'pre_production'] },
  { id: 'production', icon: 'film', stages: ['production'] },
  { id: 'post_production', icon: 'roughcuts', stages: ['post_production'] },
  { id: 'completed', icon: 'applause', stages: ['completed'] },
  { id: 'saved', icon: 'saved' },
];
const select = 'rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none';

export function StudioProjects() {
  const { viewer, account } = useViewer();
  const navigate = useNavigate();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.some((x) => x.id === tabParam) ? tabParam : 'all';
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const [genre, setGenre] = useState('');
  const [format, setFormat] = useState('');
  const [place, setPlace] = useState('');
  const [need, setNeed] = useState<NeedKey | ''>('');
  // Pay type and shoot month filters (project_details, Joey 2026-11-28): only while the switch is on.
  const detailsOn = projectDetailsOn();
  const [pay, setPay] = useState<ProjectPayType>('');
  const [month, setMonth] = useState('');
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [sort, setSort] = useState<Sort>('recent');
  const [shown, setShown] = useState(PAGE);
  const [dialog, setDialog] = useState<{ project?: DirProject } | null>(null);
  const ids = { genre: useId(), format: useId(), place: useId(), sort: useId(), pay: useId(), month: useId() };
  const me = viewer.member?.id ?? null;
  const { t, i18n } = useT('studioProjects');

  const { data: projects, isLoading } = useQuery({ queryKey: ['projects', version], queryFn: () => getProjects() });
  const { data: dir = [] } = useQuery({ queryKey: ['project-directory', account.id, version], queryFn: () => getProjectDirectory(viewer) });
  const { data: calls = [] } = useQuery({ queryKey: ['casting-calls', account.id, version], queryFn: () => listCastingCalls(viewer) });
  const { data: allowance } = useQuery({ queryKey: ['project-allowance', account.id, version], queryFn: () => getProjectAllowance(viewer) });

  const all: DirProject[] = useMemo(() => {
    const byId = new Map(dir.map((d) => [d.id, d]));
    return (projects ?? []).filter((p) => p.kind === 'Project' && byId.has(p.id)).map((p) => ({ ...p, dir: byId.get(p.id)! }));
  }, [projects, dir]);
  const featured = useMemo(() => all.filter((p) => p.dir.featuredRank != null).sort((a, b) => a.dir.featuredRank! - b.dir.featuredRank!), [all]);
  const featuredIds = featured.map((p) => p.id);
  const genres = useMemo(() => [...new Set(all.map((p) => p.dir.genre).filter(Boolean))].sort(), [all]);
  const places = useMemo(() => [...new Set(all.map((p) => p.dir.location).filter(Boolean))].sort(), [all]);
  const months = useMemo(() => (detailsOn ? [...new Set(all.map((p) => detailsOf(p)?.shootMonth ?? '').filter(Boolean))].sort() : []), [all, detailsOn]);
  const cast = useMemo(() => castNeeded(calls), [calls]);
  /** Open projects that need each thing; Cast Needed also counts projects with an open casting call. */
  const counts = useMemo(() => Object.fromEntries(NEEDS.map((n) => [n.key, all.filter((p) => p.status !== 'closed' && p.dir.stageKey !== 'completed'
    && (p.dir.needs.includes(n.key) || (n.key === 'cast' && (cast[p.id] ?? 0) > 0))).length])) as Record<NeedKey, number>, [all, cast]);

  const results = useMemo(() => {
    const stages = TABS.find((x) => x.id === tab)?.stages;
    const base = all.filter((p) => (!stages || stages.includes(p.dir.stageKey))
      && (tab !== 'saved' || p.dir.saved)
      && (!genre || p.dir.genre === genre) && (!format || p.dir.format === format) && (!place || p.dir.location === place)
      && (!need || p.dir.needs.includes(need) || (need === 'cast' && (cast[p.id] ?? 0) > 0))
      && (!detailsOn || ((!pay || detailsOf(p)?.payType === pay) && (!month || detailsOf(p)?.shootMonth === month)))
      && (!deferred || [p.title, p.summary, p.dir.genre, p.dir.format, p.dir.location, ...p.lookingFor,
        ...(detailsOf(p) ? [detailsOf(p)!.logline, detailsOf(p)!.productionCompany] : [])].some((x) => x.toLowerCase().includes(deferred))));
    const by: Record<Sort, (a: DirProject, b: DirProject) => number> = {
      recent: (a, b) => b.dir.createdAt.localeCompare(a.dir.createdAt),
      interested: (a, b) => b.dir.interested - a.dir.interested,
      title: (a, b) => a.title.localeCompare(b.title),
    };
    return [...base].sort((a, b) => by[sort](a, b) || a.title.localeCompare(b.title));
  }, [all, tab, genre, format, place, need, cast, deferred, sort, detailsOn, pay, month]);
  const mine = useMemo(() => (me ? all.filter((p) => p.ownerId === me || p.dir.faces.some((f) => f.id === me)) : []), [all, me]);
  const spotlight = featured[featured.length - 1];
  const filtering = Boolean(deferred || genre || format || place || need || (detailsOn && (pay || month)));
  const canEdit = (p: DirProject) => Boolean(me && (p.ownerId === me || canModerate(viewer)));

  const chooseTab = (id: Tab) => { setParams(id === 'all' ? {} : { tab: id }, { replace: true }); setShown(PAGE); };
  const tabs = TABS.filter((x) => x.id !== 'saved' || me);

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="projects-header" photoLabel={t('Page.photoLabel')} eyebrow={t('Page.title')} title={t('Page.title')}>
        {t('Page.intro')}
      </PhotoHeader>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <ChipRow label={t('Page.stages')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
            {tabs.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === tab} onClick={() => chooseTab(x.id)}
                className={clsx('inline-flex min-w-0 items-center gap-2 rounded-lg px-4 py-2.5 text-start text-[15px] transition',
                  x.id === tab ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}>
                <Icon name={x.icon} className="size-5 shrink-0 [stroke-width:1.45]" /><span className="min-w-0 break-words">{t(`Page.tabs.${x.id}`)}</span>
              </button>
            ))}
          </ChipRow>

          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
            <label className="relative min-w-[14rem] flex-1 basis-64">
              <span className="sr-only">{t('Page.search')}</span>
              <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
              <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder={t('Page.searchPlaceholder')}
                className="w-full rounded-full border border-line bg-surface py-2.5 ps-11 pe-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={ids.genre} className="sr-only">{t('Page.genre')}</label>
              <select id={ids.genre} value={genre} onChange={(e) => { setGenre(e.target.value); setShown(PAGE); }} className={select}>
                <option value="">{t('Page.genre')}</option>{genres.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <label htmlFor={ids.format} className="sr-only">{t('Page.format')}</label>
              <select id={ids.format} value={format} onChange={(e) => { setFormat(e.target.value); setShown(PAGE); }} className={select}>
                <option value="">{t('Page.format')}</option>{FORMATS.map((f) => <option key={f} value={f}>{formatText(f)}</option>)}
              </select>
              <label htmlFor={ids.place} className="sr-only">{t('Page.location')}</label>
              <select id={ids.place} value={place} onChange={(e) => { setPlace(e.target.value); setShown(PAGE); }} className={select}>
                <option value="">{t('Page.location')}</option>{places.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              {detailsOn && (
                <>
                  <label htmlFor={ids.pay} className="sr-only">{t('Details.payType')}</label>
                  <select id={ids.pay} value={pay} onChange={(e) => { setPay(e.target.value as ProjectPayType); setShown(PAGE); }} className={select}>
                    <option value="">{t('Details.payType')}</option>{PAY_TYPES.map((x) => <option key={x} value={x}>{payTypeText(t, x)}</option>)}
                  </select>
                  <label htmlFor={ids.month} className="sr-only">{t('Details.shootMonth')}</label>
                  <select id={ids.month} value={month} onChange={(e) => { setMonth(e.target.value); setShown(PAGE); }} className={select}>
                    <option value="">{t('Details.shootMonth')}</option>{months.map((m) => <option key={m} value={m}>{monthText(m, i18n.language)}</option>)}
                  </select>
                </>
              )}
              <div role="group" aria-label={t('Page.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                {(['grid', 'list'] as const).map((l) => (
                  <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Page.cards') : t('Page.rows')} onClick={() => setLayout(l)}
                    className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                    <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {need && (
            <p className="flex flex-wrap items-center gap-3 text-sm">
              <span><Trans t={t} i18nKey="Page.showingNeed" values={{ need: needText(need) }} components={{ strong: <strong /> }} /></span>
              <button type="button" className="text-tungsten hover:underline" onClick={() => setNeed('')}>{t('Page.showAll')}</button>
            </p>
          )}

          {tab === 'all' && !filtering && <FeaturedProjects projects={featured} />}

          <section aria-labelledby="projects-list-title" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="projects-list-title" className="font-display text-2xl">{tab === 'saved' ? t('Page.saved') : t('Page.browse')}</h2>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.sort} className="text-sm text-text/85">{t('Page.sortBy')}</label>
                <select id={ids.sort} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={select}>
                  <option value="recent">{t('Page.recent')}</option>
                  <option value="interested">{t('Page.interested')}</option>
                  <option value="title">{t('Page.titleSort')}</option>
                </select>
              </div>
            </div>
            {isLoading ? <Skeleton className="h-96" /> : results.length === 0 ? (
              <EmptyState level="h3" title={tab === 'saved' ? t('Page.noSaved') : t('Page.noMatch')}>
                {tab === 'saved' ? t('Page.noSavedBody') : t('Page.noMatchBody')}
              </EmptyState>
            ) : (
              <>
                <ul className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'flex flex-col gap-2'}>
                  {results.slice(0, shown).map((p) => (
                    <ProjectItem key={p.id} project={p} layout={layout} featuredIds={featuredIds} onEdit={canEdit(p) ? () => setDialog({ project: p }) : undefined} />
                  ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="status" className="text-sm text-text/85">{t('Page.showing', { shown: Math.min(shown, results.length), count: results.length })}</p>
                  {shown < results.length && <button type="button" className={outlineButton} onClick={() => setShown((n) => n + PAGE)}>{t('Page.loadMore')}</button>}
                </div>
              </>
            )}
          </section>
        </div>

        <aside aria-label={t('Page.aside')} className="flex flex-col gap-5">
          <CreateProjectButton allowance={allowance} onCreate={() => setDialog({})} />
          <MyProjectsCard projects={mine} onViewAll={() => chooseTab('all')} />
          <OpportunitiesCard counts={counts} picked={need} onPick={(k) => { setNeed(k); setShown(PAGE); }} />
          <ProjectSpotlight project={spotlight} />
        </aside>
      </div>

      {dialog && <ProjectDialog project={dialog.project} onClose={() => setDialog(null)} onSaved={(id) => { if (!dialog.project) navigate(projectPath({ id })); }} />}
    </div>
  );
}
