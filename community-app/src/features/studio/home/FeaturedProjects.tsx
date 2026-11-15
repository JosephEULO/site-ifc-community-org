import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getProjects } from '@/core/api';
import { useSession } from '@/core/auth/session';
import type { ProjectPreview } from '@/core/types';
import { Icon } from '@/design-system';
import { photoOr, PhotoImg, Pill, SectionTitle, StudioCard, toneFor, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { useHomeModules } from './useHomeModules';

const MAX = 5;

function Slide({ project, id, hidden }: { project: ProjectPreview; id: string; hidden: boolean }) {
  // The project's own still when it has a picture, otherwise a steady photo from the project pool.
  const photo = photoOr(project.still, useStudioPhoto(poolPhoto('project', project.id)));
  const seeking = project.status !== 'closed' && project.lookingFor.length > 0;
  return (
    <div id={id} role="group" aria-roledescription="slide" aria-label={project.title} hidden={hidden} className="flex flex-col">
      <div className="aspect-[16/10] overflow-hidden rounded-lg border border-line"><PhotoImg photo={photo} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link to={`/projects/${project.id}`} className="font-display text-xl leading-tight hover:text-tungsten">{project.title}</Link>
        {project.stage && <Pill tone={toneFor(project.stage)}>{project.stage}</Pill>}
      </div>
      <p className="mt-1 line-clamp-2 text-sm leading-snug text-text">{project.summary}</p>
      {seeking && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-text">
          <Icon name="users" className="mt-0.5 size-4 shrink-0 text-tungsten" />
          <span>Seeking {project.lookingFor.join(', ')}</span>
        </p>
      )}
    </div>
  );
}

/**
 * "Featured Projects": open projects (not Challenges) in a small carousel, one at a time, with arrows and dots.
 * Shows only while the Projects module is on for this viewer.
 */
export function FeaturedProjects() {
  const modules = useHomeModules();
  const version = useSession((s) => s.storeVersion);
  const on = modules.has('projects');
  const { data } = useQuery({ queryKey: ['projects', version], queryFn: getProjects, enabled: on });
  const [index, setIndex] = useState(0);
  const base = useId();
  if (!on) return null;
  const projects = (data ?? []).filter((p) => p.kind === 'Project' && p.status !== 'closed')
    // Projects that are looking for people come first.
    .sort((a, b) => Number(b.lookingFor.length > 0) - Number(a.lookingFor.length > 0))
    .slice(0, MAX);
  const current = Math.min(index, Math.max(projects.length - 1, 0));
  const go = (i: number) => setIndex((i + projects.length) % projects.length);

  return (
    <StudioCard aria-labelledby={`${base}-title`} className="p-4">
      <SectionTitle id={`${base}-title`} to="/projects" linkLabel="View All" className="mb-3">Featured Projects</SectionTitle>
      {!data ? (
        <div className="aspect-[16/10] animate-pulse rounded-lg bg-surface-2" />
      ) : projects.length === 0 ? (
        <p className="text-sm text-muted">No open projects right now.</p>
      ) : (
        <div role="region" aria-roledescription="carousel" aria-label="Featured projects carousel">
          {projects.map((p, i) => <Slide key={p.id} project={p} id={`${base}-slide-${i}`} hidden={i !== current} />)}
          {projects.length > 1 && (
            <div className="mt-3 flex items-center justify-between gap-2">
              <button type="button" onClick={() => go(current - 1)} aria-label="Previous project" className="grid size-8 place-items-center rounded-full border border-line text-text transition hover:border-tungsten hover:text-tungsten">
                <Icon name="arrow" className="size-4 rotate-180" />
              </button>
              <div className="flex items-center gap-1.5">
                {projects.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => go(i)}
                    aria-label={`Show project ${i + 1} of ${projects.length}: ${p.title}`}
                    aria-current={i === current ? 'true' : undefined}
                    aria-controls={`${base}-slide-${i}`}
                    className="grid size-6 place-items-center"
                  >
                    <span aria-hidden className={clsx('block size-2 rounded-full transition', i === current ? 'bg-tungsten' : 'bg-line')} />
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => go(current + 1)} aria-label="Next project" className="grid size-8 place-items-center rounded-full border border-line text-text transition hover:border-tungsten hover:text-tungsten">
                <Icon name="arrow" className="size-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </StudioCard>
  );
}
