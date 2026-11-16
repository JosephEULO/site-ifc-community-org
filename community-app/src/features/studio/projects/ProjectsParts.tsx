import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import {
  createProjectFull, FEATURED_PROJECT_LIMIT, FORMATS, NEEDS, projectLimitMessage, projectProblems, saveFeaturedProjects, saveProjectDetails, STAGES, stageLabel,
  toggleProjectBookmark, toggleProjectInterest, type NeedKey, type ProjectAllowance, type ProjectDirEntry, type ProjectFormInput, type StageKey,
} from '@/core/projectsDir';
import type { ProjectPreview } from '@/core/types';
import { Avatar, Icon, Still } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { goldButton, Pill, SectionTitle, smallOutline, StudioCard, type PillTone } from '../kit';

export interface DirProject extends ProjectPreview { dir: ProjectDirEntry }

export const STAGE_TONE: Record<StageKey, PillTone> = {
  development: 'blue', pre_production: 'goldSolid', production: 'green', post_production: 'rose', completed: 'neutral',
};
export const projectPath = (p: { id: string }) => `/projects/${p.id}`;
const needShort = (k: NeedKey) => NEEDS.find((n) => n.key === k)?.short ?? k;
/** "Drama · Short · Jersey City, NJ", leaving out what isn't set. */
export const projectLine = (p: DirProject) => [p.dir.genre, p.dir.format, p.dir.location].filter(Boolean).join(' · ');

/** Save for later (private to you). */
export function BookmarkButton({ project, className }: { project: DirProject; className?: string }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  if (!viewer.member) return null;
  const on = project.dir.saved;
  return (
    <button type="button" aria-pressed={on} aria-label={on ? `Remove ${project.title} from saved projects` : `Save ${project.title}`}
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
  const label = `${n} Interested`;
  if (!viewer.member) return <span className="text-sm text-text/85">{label}</span>;
  return (
    <button type="button" aria-pressed={project.dir.iAmInterested}
      aria-label={project.dir.iAmInterested ? `Stop following ${project.title} (${n} interested)` : `Follow ${project.title} for updates (${n} interested)`}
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
  if (!canModerate(viewer)) return null;
  const featured = featuredIds.includes(project.id);
  return (
    <span className="text-xs">
      <button type="button" className={smallOutline} disabled={!featured && featuredIds.length >= FEATURED_PROJECT_LIMIT} onClick={async () => {
        const r = await saveFeaturedProjects(viewer, featured ? featuredIds.filter((id) => id !== project.id) : [...featuredIds, project.id]);
        if (!r.ok) return setError(r.errors[0] ?? 'That didn’t work.');
        setError(null);
        await qc.invalidateQueries({ queryKey: ['project-directory'] });
      }}>{featured ? 'Unfeature' : 'Feature'}<span className="sr-only">: {project.title}</span></button>
      {error && <span role="alert" className="ml-2 text-danger">{error}</span>}
    </span>
  );
}

function Faces({ project }: { project: DirProject }) {
  const others = Math.max(0, project.dir.teamSize - project.dir.faces.length);
  return (
    <p className="flex items-center gap-2 text-sm text-text/85">
      <span className="flex -space-x-2" aria-hidden>{project.dir.faces.map((f) => <Avatar key={f.id} member={f} to={f.handle ? `/members/${f.handle}` : undefined} size="sm" className="size-7 ring-2 ring-surface" />)}</span>
      {others > 0 ? `+${others} collaborators` : project.dir.teamSize === 1 ? '1 collaborator' : `${project.dir.teamSize} collaborators`}
    </p>
  );
}

export function FeaturedProjects({ projects }: { projects: DirProject[] }) {
  const rail = useRef<HTMLUListElement>(null);
  if (!projects.length) return null;
  const scroll = (d: 1 | -1) => rail.current?.scrollBy?.({ left: d * 260, behavior: 'smooth' });
  return (
    <section aria-labelledby="projects-featured" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle id="projects-featured">Featured Projects</SectionTitle>
        {projects.length > 3 && (
          <div className="flex gap-2">
            <button type="button" className="grid size-8 place-items-center rounded-full border border-line hover:border-tungsten" aria-label="Earlier featured projects" onClick={() => scroll(-1)}><Icon name="chevron" className="size-4 rotate-90" /></button>
            <button type="button" className="grid size-8 place-items-center rounded-full border border-tungsten text-tungsten" aria-label="More featured projects" onClick={() => scroll(1)}><Icon name="chevron" className="size-4 -rotate-90" /></button>
          </div>
        )}
      </div>
      <ul ref={rail} className="no-scrollbar flex snap-x gap-4 overflow-x-auto pb-1">
        {projects.map((p) => (
          <li key={p.id} className="w-60 shrink-0 snap-start">
            <StudioCard as="article" className="relative flex h-full flex-col overflow-hidden">
              <Link to={projectPath(p)} tabIndex={-1} aria-hidden><Still still={p.still} className="aspect-[16/9]" decorative /></Link>
              <BookmarkButton project={p} className="absolute right-2 top-2 bg-ink/70" />
              <div className="flex flex-1 flex-col gap-2 p-3">
                <h3 className="font-display text-lg leading-tight"><Link to={projectPath(p)} className="hover:text-tungsten">{p.title}</Link></h3>
                <p className="line-clamp-2 text-sm text-text/85">{p.summary}</p>
                <div className="flex flex-wrap gap-1.5">
                  {p.dir.format && <Pill tone="violet">{p.dir.format}</Pill>}
                  <Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageLabel(p.dir.stageKey)}</Pill>
                  {p.dir.needs[0] && <Pill tone="gold">Seeking {needShort(p.dir.needs[0])}</Pill>}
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
  const seeking = p.lookingFor.length ? p.lookingFor.join(', ') : p.dir.needs.map(needShort).join(', ');
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <BookmarkButton project={p} />
      {onEdit && <button type="button" className={smallOutline} onClick={onEdit}>Edit<span className="sr-only"> {p.title}</span></button>}
      <FeatureToggle project={p} featuredIds={featuredIds} />
      <Link to={projectPath(p)} className={smallOutline}>View Project<span className="sr-only">: {p.title}</span><Icon name="arrow" className="size-3.5" /></Link>
    </div>
  );
  if (layout === 'grid') {
    return (
      <li>
        <StudioCard as="article" className="flex h-full flex-col overflow-hidden">
          <Still still={p.still} className="aspect-[16/9]" decorative />
          <div className="flex flex-1 flex-col gap-2 p-3">
            <h3 className="font-display text-lg leading-tight">{p.title}</h3>
            {projectLine(p) && <p className="text-xs text-text/85">{projectLine(p)}</p>}
            <div><Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageLabel(p.dir.stageKey)}</Pill></div>
            {seeking && <p className="text-sm"><span className="text-text/85">Seeking </span>{seeking}</p>}
            <div className="mt-auto flex flex-col gap-2 pt-1"><InterestedButton project={p} />{actions}</div>
          </div>
        </StudioCard>
      </li>
    );
  }
  return (
    <li>
      {/* Wraps instead of squeezing: the title and "Seeking" columns keep a minimum width (a fixed grid used to
          leave "Seeking" about 65px wide, three lines for "Writers, Producers"). */}
      <StudioCard as="article" className="flex flex-wrap items-center gap-x-4 gap-y-3 p-2">
        <Still still={p.still} className="aspect-[16/9] w-full shrink-0 rounded-md sm:w-32" decorative />
        <div className="min-w-[12rem] flex-1 basis-56">
          <h3 className="truncate font-display text-lg leading-tight">{p.title}</h3>
          {projectLine(p) && <p className="break-words text-xs text-text/85">{projectLine(p)}</p>}
        </div>
        <div className="shrink-0"><Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageLabel(p.dir.stageKey)}</Pill></div>
        <div className="min-w-[9rem] flex-1 basis-40 text-sm">
          {seeking ? <><p className="text-text/85">Seeking</p><p className="break-words">{seeking}</p></> : <p className="text-text/85">Not seeking anyone</p>}
          <InterestedButton project={p} />
        </div>
        <div className="ml-auto shrink-0">{actions}</div>
      </StudioCard>
    </li>
  );
}

/**
 * Create a Project (Joey, Nov 16): every member while Member projects is on, up to 3 a day; the team has no limit.
 * At the limit it says when the next one frees up. With the switch off, it's the Filmmaker membership and up.
 */
export function CreateProjectButton({ allowance, onCreate }: { allowance: ProjectAllowance | undefined; onCreate: () => void }) {
  const { viewer } = useViewer();
  if (!viewer.member) return <Link to="/join" className={clsx(goldButton, 'w-full py-3 text-base')}><Icon name="plus" className="size-5" />Join to create a project</Link>;
  if (allowance && !allowance.canCreate && allowance.limit !== null && allowance.nextAt) {
    return (
      <StudioCard className="flex flex-col gap-2 p-4 text-sm" role="status">
        <p className="font-semibold">Create a Project</p>
        <p className="text-text/85">{projectLimitMessage(allowance.limit, allowance.nextAt)}</p>
      </StudioCard>
    );
  }
  if (allowance && !allowance.canCreate) {
    return (
      <StudioCard className="flex flex-col gap-2 p-4 text-sm">
        <p className="font-semibold">Create a Project</p>
        <p className="text-text/85">Creating projects comes with the Filmmaker membership and up. You can still follow projects, save them and ask to join.</p>
        <Link to="/settings#membership" className={smallOutline}>See memberships</Link>
      </StudioCard>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} disabled={allowance === undefined} onClick={onCreate}><Icon name="plus" className="size-5" />Create a Project</button>
      {allowance?.left != null && allowance.left < (allowance.limit ?? 0) && (
        <p className="text-center text-xs text-muted">You can start {allowance.left} more {allowance.left === 1 ? 'project' : 'projects'} today.</p>
      )}
    </div>
  );
}

export function MyProjectsCard({ projects, onViewAll }: { projects: DirProject[]; onViewAll: () => void }) {
  const { viewer } = useViewer();
  if (!viewer.member) return null;
  return (
    <StudioCard aria-labelledby="projects-mine" className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <h2 id="projects-mine" className="font-display text-xl">My Projects</h2>
        {projects.length > 3 && <button type="button" onClick={onViewAll} className="text-sm text-tungsten hover:underline">View all</button>}
      </div>
      {projects.length === 0 && <p className="text-sm text-text/85">Projects you create or join show here.</p>}
      <ul className="flex flex-col gap-2">
        {projects.slice(0, 3).map((p) => (
          <li key={p.id}>
            <Link to={projectPath(p)} className="flex items-center gap-3 rounded-lg p-1 hover:bg-surface-2">
              <Still still={p.still} className="aspect-square w-12 shrink-0 rounded-md" decorative />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.title}</span>
                <Pill tone={STAGE_TONE[p.dir.stageKey]}>{stageLabel(p.dir.stageKey)}</Pill>
              </span>
              <Icon name="chevron" className="size-4 -rotate-90 text-text/85" />
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function OpportunitiesCard({ counts, onPick, picked }: { counts: Record<NeedKey, number>; onPick: (k: NeedKey | '') => void; picked: NeedKey | '' }) {
  return (
    <StudioCard aria-labelledby="projects-opps" className="flex flex-col gap-2 p-5">
      <h2 id="projects-opps" className="font-display text-xl">Collaboration Opportunities</h2>
      <ul className="flex flex-col">
        {NEEDS.map((n) => (
          <li key={n.key}>
            <button type="button" aria-pressed={picked === n.key} onClick={() => onPick(picked === n.key ? '' : n.key)}
              className={clsx('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-[15px] transition hover:bg-surface-2', picked === n.key && 'bg-surface-2 text-tungsten')}>
              <Icon name={n.icon} className="size-5" />
              <span className="flex-1">{n.label}</span>
              <span className="grid min-w-7 place-items-center rounded-full bg-tungsten px-2 text-xs font-semibold text-ink">{counts[n.key]}</span>
            </button>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function ProjectSpotlight({ project }: { project: DirProject | undefined }) {
  if (!project) return null;
  return (
    <StudioCard aria-labelledby="projects-spotlight" className="flex flex-col gap-3 p-5">
      <h2 id="projects-spotlight" className="flex items-center gap-2 font-display text-xl"><Icon name="spark" className="size-5 text-tungsten" />Project Spotlight</h2>
      <div className="flex gap-3">
        <Still still={project.still} className="aspect-[3/4] w-28 shrink-0 rounded-md" decorative />
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="font-display text-lg leading-tight">{project.title}</h3>
          <p className="line-clamp-4 text-sm text-text/85">{project.summary}</p>
          {project.dir.needs.includes('cast') && <div><Pill tone="violet">Casting Now</Pill></div>}
        </div>
      </div>
      <Link to={projectPath(project)} className={smallOutline}>View Project<span className="sr-only">: {project.title}</span><Icon name="arrow" className="size-3.5" /></Link>
    </StudioCard>
  );
}

const emptyInput = (): ProjectFormInput => ({ title: '', summary: '', stageKey: 'development', genre: '', format: '', location: '', lookingFor: [], needs: [] });

/** Create a Project (Filmmaker tier and up, and staff), or edit one (its owner and staff). */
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
  const set = <K extends keyof ProjectFormInput>(k: K, v: ProjectFormInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  return (
    <AdminDialog title={project ? `Edit ${project.title}` : 'Create a Project'} description={project ? 'Pictures and the About text are on the project’s own page.' : 'Tell the Collective what you’re making and who you need. You can add pictures from the project’s page.'} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const data = { ...input, lookingFor: roles.split(',').map((x) => x.trim()).filter(Boolean) };
        const problems = projectProblems(data);
        if (problems.length) return setErrors(problems);
        setBusy(true);
        const r = project ? await saveProjectDetails(viewer, project.id, data) : await createProjectFull(viewer, data);
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        await qc.invalidateQueries();
        onSaved?.(project ? project.id : (r.value as string));
        onClose();
      }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        <label className={labelClass}>What it’s about<textarea value={input.summary} rows={3} maxLength={300} onChange={(e) => set('summary', e.target.value)} className={inputClass} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Stage
            <select value={input.stageKey} onChange={(e) => set('stageKey', e.target.value as StageKey)} className={inputClass}>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>Format
            <select value={input.format} onChange={(e) => set('format', e.target.value as ProjectFormInput['format'])} className={inputClass}>
              <option value="">Choose one</option>
              {FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
          <label className={labelClass}>Genre<input value={input.genre} maxLength={40} onChange={(e) => set('genre', e.target.value)} className={inputClass} placeholder="Drama" /></label>
          <label className={labelClass}>Where<input value={input.location} maxLength={80} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder="Newark, NJ" /></label>
        </div>
        <label className={labelClass}>Roles you’re looking for (separated by commas)<input value={roles} onChange={(e) => setRoles(e.target.value)} className={inputClass} placeholder="DP, Editor, Sound" /></label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">What the project needs</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {NEEDS.map((n) => (
              <label key={n.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.needs.includes(n.key)}
                  onChange={(e) => set('needs', e.target.checked ? [...input.needs, n.key] : input.needs.filter((x) => x !== n.key))} />
                {n.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Errors errors={errors} />
        <div className="flex justify-end gap-2">
          <button type="button" className="px-4 py-2 text-sm text-muted hover:text-text" onClick={onClose}>Cancel</button>
          <button type="submit" className={goldButton} disabled={busy}>{busy ? 'Saving…' : project ? 'Save changes' : 'Create project'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}
