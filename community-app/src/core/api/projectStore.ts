/**
 * DEMO PROJECT STORE: the seed projects and challenges plus any that moderators or the super-admin
 * create, and changes to them. Saved to this browser's localStorage only. Phase 2 moves them to the
 * database with the same shape.
 */
import { projects as seedProjects } from './seed';
import type { ProjectPreview } from '../types';

const KEY = 'ifc-demo-projects-v1';

function load(): ProjectPreview[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProjectPreview[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* fall back to seed */ }
  return structuredClone(seedProjects);
}

let projects: ProjectPreview[] = load();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(projects)); } catch { /* ignore */ }
}

export const projectStore = {
  all(): ProjectPreview[] {
    return projects;
  },
  byId(id: string): ProjectPreview | undefined {
    return projects.find((p) => p.id === id);
  },
  upsert(event: ProjectPreview) {
    const i = projects.findIndex((e) => e.id === event.id);
    if (i >= 0) projects = projects.map((e) => (e.id === event.id ? event : e));
    else projects = [...projects, event];
    save();
  },
  reset() {
    projects = structuredClone(seedProjects);
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
