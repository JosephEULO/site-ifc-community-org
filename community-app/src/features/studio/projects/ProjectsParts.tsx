import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import {
  createProjectFull, FEATURED_PROJECT_LIMIT, FORMATS, LOGLINE_MIN, NEEDS, PROJECT_DETAIL_LIMITS, projectDetailProblems, projectLimitMessage, projectProblems, saveFeaturedProjects, saveProjectDetails, STAGES,
  toggleProjectBookmark, toggleProjectInterest, type NeedKey, type ProjectAllowance, type ProjectDirEntry, type ProjectFormInput, type StageKey,
} from '@/core/projectsDir';
import type { ProjectPreview } from '@/core/types';
import { Avatar, Icon, inlineSign } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { goldButton, Pill, SectionTitle, smallOutline, StudioCard, type PillTone } from '../kit';
import { formatText, needText, stageKeyText } from '../terms';
import { fmtList, fmtNumber, useT } from '@/core/i18n';
import { aboutLeftOver, projectBlurb, ProjectCardImage, ProjectDetailsFields, projectDetailsOn, startingDetails, withoutNewLogline } from '@/features/projects/ProjectDetails';

export interface DirProject extends ProjectPreview { dir: ProjectDirEntry }

export const STAGE_TONE: Record<StageKey, PillTone> = {
  development: 'blue', pre_production: 'goldSolid', production: 'green', post_production: 'rose', completed: 'neutral',
};
export const projectPath = (p: { id: string }) => `/projects/${p.id}`;
const needShort = (k: NeedKey) => needText(k, true);
/** "Drama · Short · Jersey City, NJ", leaving out what isn't set. */
export const projectLine = (p: DirProject) => [p.dir.genre, formatText(p.dir.format), p.dir.location].filter(Boolean).join(' · ');

/** Save for later (private to you). */
export function BookmarkButton({ project, className }: { project: DirProject; className?: string }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { t } = useT('studioProjects');
  if (!viewer.member) return null;
  const on = project.dir.saved;
  return (
    <button type="button" aria-pressed={on} aria-label={on ? t('Parts.unsave', { title: project.title }) : t('Parts.save', { title: project.title })}
      className={clsx('grid size-8 place-items-center rounded-md transition', on ? 'text-tungsten' : 'text-text hover:text-tungsten', className)}
      onClick={async () => { await toggleProjectBookmark(viewer, project.id); await qc.invalidateQueries({ queryKey: ['project-directory'] }); }}>
      <Icon name="saved" className={clsx('size-5', on && '[&_path]:fill-current')} />
    </button>
  );
}

/** Interested: follow a project for updates (separate from Ask to join, Joey 2026-11-16). */
export function InterestedButton({ project }: { project: DirProject }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const n = project.dir.interested;
  const { t } = useT('studioProjects');
  const label = t('Parts.interested', { n: fmtNumber(n) });
  if (!viewer.member) return <span className="text-sm text-text/85">{label}</span>;
  return (
    <button type="button" aria-pressed={project.dir.iAmInterested}
      aria-label={project.dir.iAmInterested ? t('Parts.stopFollowing', { title: project.title, n: fmtNumber(n) }) : t('Parts.follow', { title: project.title, n: fmtNumber(n) })}
      onClick={async () => { await toggleProjectInterest(viewer, project.id); await qc.invalidateQueries({ queryKey: ['project-directory'] }); }}
      className={clsx('inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm transition', project.dir.iAmInterested ? 'text-tungsten' : 'text-text/85 hover:text-tungsten')}>
      <Icon name="users" className="size-4" />{label}
    </button>
  );
}

function FeatureToggle({ project, featuredIds }: { project: DirProject; featuredIds: string[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioProjects');
  if (!canModerate(viewer)) return null;
  const featured = featuredIds.includes(project.id);
  return (
    <span className="text-xs">
      <button type="button" className={smallOutline} disabled={!featured && featuredIds.length >= FEATURED_PROJECT_LIMIT} onClick={async () => {
        const r = await saveFeaturedProjects(viewer, featured ? featuredIds.filter((id) => id !== project.id) : [...featuredIds, project.id]);
        if (!r.ok) return setError(r.errors[0] ?? t('Parts.failed'));
        setError(null);
        await qc.invalidateQueries({ queryKey: ['project-directory'] });
      }}>{featured ? t('Parts.unfeature') : t('Parts.feature')}<span className="sr-only">: {project.title}</span></button>
      {error && <span role="alert" className="ms-2 text-danger">{error}</span>}
    </span>
  );
}

function Faces({ project }: { project: DirProject }) {
  const others = Math.max(0, project.dir.teamSize - project.dir.faces.length);
  const { t } = useT('studioProjects');
  return (
    <p className="flex items-center gap-2 text-sm text-text/85">
      <span className="flex -space-x-2" aria-hidden>{project.dir.faces.map((f) => <Avatar key={f.id} member={f} to={f.handle ? `/members/${f.handle}` : undefined} size="sm" className="size-7 ring-2 ring-surface" />)}</span>
      {others > 0 ? t('Parts.moreCollaborators', { n: fmtNumber(others) }) : t('Parts.collaborators', { count: project.dir.teamSize, n: fmtNumber(project.dir.teamSize) })}
    </p>
  );
}

export function FeaturedProjects({ projects }: { projects: DirProject[] }) {
  const rail = useRef<HTMLUListElement>(null);
  const { t } = useT('studioProjects');
  if (!projects.length) return null;
  const scroll = (d: 1 | -1) => rail.current?.scrollBy?.({ left: d * 260 * inlineSign(), behavior: 'smooth' });
  return (
    <section aria-labelledby="projects-featured" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle id="projects-featured">{t('Parts.featured')}</SectionTitle>
        {projects.length > 3 && (
          <div className="flex gap-2">
            <button type="button" className="grid size-8 place-items-center rounded-full border border-line hover:border-tungsten" aria-label={t('Parts.earlier')} onClick={() => scroll(-1)}><Icon name="chevron" className="size-4 rotate-90 rtl:-rotate-90" /></button>
            <button type="button" className="grid size-8 place-items-center rounded-full border border-tungsten text-tungsten" aria-label={t('Parts.more')} onClick={() => scroll(1)}><Icon name="chevron" className="size-4 -rotate-90 rtl:rotate-90" /></button>
          </div>
        )}
      </div>
      <ul ref={rail} className="no-scrollbar flex snap-x gap-4 overflow-x-auto pb-1">
        {projects.map((p) => (
          <li key={p.id} className="w-60 shrink-0 snap-start">
            <StudioCard as="article" className="relative flex h-full flex-col overflow-hidden">
              <Link to={projectPath(p)} tabIndex={-1} aria-hidden><ProjectCardImage project={p} className="aspect-[16/9]" decorative /></Link>
              <BookmarkButton project={p} className="absolute end-2 top-2 bg-ink/70" />
              <div className="flex flex-1 flex-col gap-2 p-3">
                <h3 className="font-display text-lg leading-tight"><Link to={projectPath(p)} className="hover:text-tungsten as-written">{p.title}</Link></h3>
                <p className="line-clamp-2 text-sm text-text/85">{projectBlurb(p)}</p>
                <div className="flex flex-wrap gap-1.5">
                  {p.dir.format && <Pill tone="violet">{formatText(p.dir.format)}</Pill>}
                  <Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageKeyText(p.dir.stageKey)}</Pill>
                  {p.dir.needs[0] && <Pill tone="gold">{t('Parts.seekingOne', { what: needShort(p.dir.needs[0]) })}</Pill>}
                </div>
                <div className="mt-auto pt-1"><Faces project={p} /></div>
              </div>
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One project in Browse Projects: a row (as in the mockup) or a card. */
export function ProjectItem({ project: p, layout, featuredIds, onEdit }: { project: DirProject; layout: 'list' | 'grid'; featuredIds: string[]; onEdit?: () => void }) {
  const { t } = useT('studioProjects');
  const seeking = p.lookingFor.length ? fmtList(p.lookingFor) : fmtList(p.dir.needs.map(needShort));
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <BookmarkButton project={p} />
      {onEdit && <button type="button" className={smallOutline} onClick={onEdit}>{t('Parts.edit')}<span className="sr-only"> {p.title}</span></button>}
      <FeatureToggle project={p} featuredIds={featuredIds} />
      <Link to={projectPath(p)} className={smallOutline}>{t('Parts.view')}<span className="sr-only">: {p.title}</span><Icon name="arrow" className="size-3.5" /></Link>
    </div>
  );
  if (layout === 'grid') {
    return (
      <li>
        <StudioCard as="article" className="flex h-full flex-col overflow-hidden">
          <ProjectCardImage project={p} className="aspect-[16/9]" decorative />
          <div className="flex flex-1 flex-col gap-2 p-3">
            <h3 className="font-display text-lg leading-tight as-written">{p.title}</h3>
            {projectLine(p) && <p className="text-xs text-text/85">{projectLine(p)}</p>}
            <div><Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageKeyText(p.dir.stageKey)}</Pill></div>
            {seeking && <p className="text-sm"><span className="text-text/85">{t('Parts.seekingPrefix')}</span>{seeking}</p>}
            <div className="mt-auto flex flex-col gap-2 pt-1"><InterestedButton project={p} />{actions}</div>
          </div>
        </StudioCard>
      </li>
    );
  }
  return (
    <li>
      {/* The same columns in every row, by the room the list has (LOOK-001; owner, Dec 23, 2026: "this looks off"): picture,
          title with its stage, Seeking, then the buttons. With less room the buttons take their own line in every row, and
          on a phone the parts stack. It used to wrap row by row, so one long line moved everything. */}
      <StudioCard as="article" className="@container">
        <div className="grid gap-x-5 gap-y-3 p-3 @xl:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)] @xl:items-center @4xl:grid-cols-[8rem_minmax(0,1.2fr)_minmax(0,1fr)_20.5rem]">
          <ProjectCardImage project={p} className="aspect-[16/9] w-full rounded-md" decorative />
          <div className="min-w-0">
            <h3 className="break-words font-display text-lg leading-tight as-written">{p.title}</h3>
            {projectLine(p) && <p className="mt-0.5 break-words text-xs text-text/85">{projectLine(p)}</p>}
            <div className="mt-2"><Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageKeyText(p.dir.stageKey)}</Pill></div>
          </div>
          <div className="min-w-0 text-sm">
            {seeking ? <><p className="text-xs text-text/85">{t('Parts.seeking')}</p><p className="break-words">{seeking}</p></> : <p className="text-text/85">{t('Parts.notSeeking')}</p>}
            <div className="mt-1 -ms-2"><InterestedButton project={p} /></div>
          </div>
          <div className="@xl:col-span-3 @xl:justify-self-end @4xl:col-span-1 @4xl:[&>div]:justify-end">{actions}</div>
        </div>
      </StudioCard>
    </li>
  );
}

/**
 * Create a Project (Joey, Nov 16): every member while Member projects is on, up to 3 a day; the team has no limit.
 * At the limit it says when the next one frees up. With the switch off, it's Collective+ Creator and up.
 */
export function CreateProjectButton({ allowance, onCreate }: { allowance: ProjectAllowance | undefined; onCreate: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studioProjects');
  if (!viewer.member) return <Link to="/join" className={clsx(goldButton, 'w-full py-3 text-base')}><Icon name="plus" className="size-5" />{t('Parts.joinToCreate')}</Link>;
  if (allowance && !allowance.canCreate && allowance.limit !== null && allowance.nextAt) {
    return (
      <StudioCard className="flex flex-col gap-2 p-4 text-sm" role="status">
        <p className="font-semibold">{t('Parts.create')}</p>
        <p className="text-text/85">{projectLimitMessage(allowance.limit, allowance.nextAt)}</p>
      </StudioCard>
    );
  }
  if (allowance && !allowance.canCreate) {
    return (
      <StudioCard className="flex flex-col gap-2 p-4 text-sm">
        <p className="font-semibold">{t('Parts.create')}</p>
        <p className="text-text/85">{t('Parts.tierNote')}</p>
        <Link to="/settings#membership" className={smallOutline}>{t('Parts.memberships')}</Link>
      </StudioCard>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} disabled={allowance === undefined} onClick={onCreate}><Icon name="plus" className="size-5" />{t('Parts.create')}</button>
      {allowance?.left != null && allowance.left < (allowance.limit ?? 0) && (
        <p className="text-center text-xs text-muted">{t('Parts.leftToday', { count: allowance.left })}</p>
      )}
    </div>
  );
}

export function MyProjectsCard({ projects, onViewAll }: { projects: DirProject[]; onViewAll: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studioProjects');
  if (!viewer.member) return null;
  return (
    <StudioCard aria-labelledby="projects-mine" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="projects-mine" className="font-display text-xl">{t('Parts.mine')}</h2>
        {projects.length > 3 && <button type="button" onClick={onViewAll} className="text-sm text-tungsten hover:underline">{t('Parts.viewAll')}</button>}
      </div>
      {projects.length === 0 && <p className="text-sm text-text/85">{t('Parts.mineEmpty')}</p>}
      <ul className="flex flex-col gap-2">
        {projects.slice(0, 3).map((p) => (
          <li key={p.id}>
            <Link to={projectPath(p)} className="flex items-center gap-3 rounded-lg p-1 hover:bg-surface-2">
              <ProjectCardImage project={p} className="aspect-square w-12 shrink-0 rounded-md" decorative />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium as-written">{p.title}</span>
                <Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageKeyText(p.dir.stageKey)}</Pill>
              </span>
              <Icon name="chevron" className="size-4 -rotate-90 text-text/85 rtl:rotate-90" />
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function OpportunitiesCard({ counts, onPick, picked }: { counts: Record<NeedKey, number>; onPick: (k: NeedKey | '') => void; picked: NeedKey | '' }) {
  const { t } = useT('studioProjects');
  return (
    <StudioCard aria-labelledby="projects-opps" className="flex flex-col gap-2 p-5">
      <h2 id="projects-opps" className="font-display text-xl">{t('Parts.opps')}</h2>
      <ul className="flex flex-col">
        {NEEDS.map((n) => (
          <li key={n.key}>
            <button type="button" aria-pressed={picked === n.key} onClick={() => onPick(picked === n.key ? '' : n.key)}
              className={clsx('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-start text-[15px] transition hover:bg-surface-2', picked === n.key && 'bg-surface-2 text-tungsten')}>
              <Icon name={n.icon} className="size-5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{needText(n.key)}</span>
              <span className="grid min-w-7 place-items-center rounded-full bg-tungsten px-2 text-xs font-semibold text-ink">{fmtNumber(counts[n.key])}</span>
            </button>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function ProjectSpotlight({ project }: { project: DirProject | undefined }) {
  const { t } = useT('studioProjects');
  if (!project) return null;
  return (
    <StudioCard aria-labelledby="projects-spotlight" className="flex flex-col gap-3 p-5">
      <h2 id="projects-spotlight" className="flex items-center gap-2 font-display text-xl"><Icon name="spark" className="size-5 text-tungsten" />{t('Parts.spotlight')}</h2>
      <div className="flex gap-3">
        <ProjectCardImage project={project} className="aspect-[3/4] w-28 shrink-0 rounded-md" decorative />
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="font-display text-lg leading-tight as-written">{project.title}</h3>
          <p className="line-clamp-4 text-sm text-text/85">{projectBlurb(project)}</p>
          {project.dir.needs.includes('cast') && <div><Pill tone="violet">{t('Parts.castingNow')}</Pill></div>}
        </div>
      </div>
      <Link to={projectPath(project)} className={smallOutline}>{t('Parts.view')}<span className="sr-only">: {project.title}</span><Icon name="arrow" className="size-3.5" /></Link>
    </StudioCard>
  );
}

const emptyInput = (): ProjectFormInput => ({ title: '', summary: '', stageKey: 'development', genre: '', format: '', location: '', lookingFor: [], needs: [] });

/** Create a Project (Collective+ Creator and up, and staff), or edit one (its owner and staff). */
export function ProjectDialog({ project, onClose, onSaved }: { project?: DirProject; onClose: () => void; onSaved?: (id: string) => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [input, setInput] = useState<ProjectFormInput>(project ? {
    title: project.title, summary: project.summary, stageKey: project.dir.stageKey, genre: project.dir.genre, format: project.dir.format,
    location: project.dir.location, lookingFor: project.lookingFor, needs: project.dir.needs,
  } : emptyInput());
  const [roles, setRoles] = useState(input.lookingFor.join(', '));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Image, banner, video and the rest (project_details, Joey 2026-11-28): only while the switch is on.
  const detailsOn = projectDetailsOn();
  const [starting] = useState(() => startingDetails(project));
  const [details, setDetails] = useState(starting);
  // The logline takes the place of "What it's about" while the details are on (FOUNDER-001). The project list, search,
  // saved projects and the reports queue read the summary, so the logline is saved as the summary too. The old box only
  // stays for an older project whose About text fits nowhere else.
  const [keepAbout] = useState(() => !detailsOn || aboutLeftOver(project, starting));
  const [uploading, setUploading] = useState(false);
  const loglineHint = useId();
  const { t } = useT('studioProjects');
  const set = <K extends keyof ProjectFormInput>(k: K, v: ProjectFormInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  return (
    <AdminDialog title={project ? t('Dialog.edit', { title: project.title }) : t('Parts.create')} description={detailsOn ? (project ? t('Dialog.editNote') : t('Dialog.createNote')) : t('Dialog.createNoteShort')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const logline = details.logline.trim();
        // Another change to an older project doesn't wait for a logline: with none written, its About text stays where it was.
        const asBefore = project && !keepAbout && [...logline].length < LOGLINE_MIN ? withoutNewLogline(project, starting, details) : null;
        const data = { ...input, summary: keepAbout || asBefore ? input.summary : logline, lookingFor: roles.split(',').map((x) => x.trim()).filter(Boolean), ...(detailsOn ? { details: asBefore ?? details } : {}) };
        const shortLogline = !keepAbout && !asBefore && [...logline].length < LOGLINE_MIN;
        const problems = [
          ...(shortLogline ? [t('Details.errors.loglineShort', { min: LOGLINE_MIN, max: PROJECT_DETAIL_LIMITS.logline })] : []),
          // The logline's own message above says what to fix; the summary's would name a box that isn't there.
          ...projectProblems(shortLogline ? { ...data, summary: '-'.repeat(LOGLINE_MIN) } : data),
          ...(detailsOn ? projectDetailProblems(details) : []),
        ];
        if (problems.length) return setErrors(problems);
        setBusy(true);
        const r = project ? await saveProjectDetails(viewer, project.id, data) : await createProjectFull(viewer, data);
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        await qc.invalidateQueries();
        onSaved?.(project ? project.id : (r.value as string));
        onClose();
      }}>
        <label className={labelClass}>{t('Dialog.title')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        {detailsOn && (
          <label className={labelClass}>{t('Details.logline')}
            <textarea value={details.logline} rows={2} maxLength={PROJECT_DETAIL_LIMITS.logline} onChange={(e) => setDetails((d) => ({ ...d, logline: e.target.value.replace(/\n/g, ' ') }))}
              className={inputClass} placeholder={t('Details.loglinePlaceholder')} required={!keepAbout && !project} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault(); }} aria-describedby={loglineHint} />
            <span id={loglineHint} className="text-xs font-normal normal-case tracking-normal text-muted">{t('Details.loglineHint')}</span>
          </label>
        )}
        {keepAbout && <label className={labelClass}>{t('Dialog.about')}<textarea value={input.summary} rows={3} maxLength={300} onChange={(e) => set('summary', e.target.value)} className={inputClass} required /></label>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('Dialog.stage')}
            <select value={input.stageKey} onChange={(e) => set('stageKey', e.target.value as StageKey)} className={inputClass}>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{stageKeyText(s.key)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Dialog.format')}
            <select value={input.format} onChange={(e) => set('format', e.target.value as ProjectFormInput['format'])} className={inputClass}>
              <option value="">{t('Dialog.choose')}</option>
              {FORMATS.map((f) => <option key={f} value={f}>{formatText(f)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Dialog.genre')}<input value={input.genre} maxLength={40} onChange={(e) => set('genre', e.target.value)} className={inputClass} placeholder={t('Dialog.genrePlaceholder')} /></label>
          <label className={labelClass}>{t('Dialog.where')}<input value={input.location} maxLength={80} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder={t('Dialog.wherePlaceholder')} /></label>
        </div>
        <label className={labelClass}>{t('Dialog.roles')}<input value={roles} onChange={(e) => setRoles(e.target.value)} className={inputClass} placeholder={t('Dialog.rolesPlaceholder')} /></label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Dialog.needs')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {NEEDS.map((n) => (
              <label key={n.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.needs.includes(n.key)}
                  onChange={(e) => set('needs', e.target.checked ? [...input.needs, n.key] : input.needs.filter((x) => x !== n.key))} />
                {needText(n.key)}
              </label>
            ))}
          </div>
        </fieldset>
        {detailsOn && <ProjectDetailsFields value={details} title={input.title} onChange={setDetails} onBusy={setUploading} />}
        <Errors errors={errors} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="px-4 py-2 text-sm text-muted hover:text-text" onClick={onClose}>{t('Dialog.cancel')}</button>
          <button type="submit" className={goldButton} disabled={busy || uploading}>{busy ? t('Dialog.saving') : project ? t('Dialog.save') : t('Dialog.createButton')}</button>
        </div>
      </form>
    </AdminDialog>
  );
}
