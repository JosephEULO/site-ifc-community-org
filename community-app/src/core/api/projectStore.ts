/**
 * DEMO PROJECT STORE: the seed projects and challenges plus any that moderators or the super-admin
 * create, and changes to them. Saved to this browser's localStorage only. Phase 2 moves them to the
 * database with the same shape.
 */
import { projects as seedProjects } from './seed';
import { trashedStore } from './trashedStore';
import type { ProjectPreview } from '../types';
import { adminStore } from './adminStore';
import { DEMO_PROJECTS } from '../demo/content';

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
  /** Everything on show: things in the trash (or in a trashed Space) are left out. */
  all(): ProjectPreview[] {
    const demo = adminStore.isModuleOn('demo_content') ? DEMO_PROJECTS : [];
    return [...projects.filter((x) => !trashedStore.has('project', x.id) && !trashedStore.has('space', x.spaceId)), ...demo];
  },
  byId(id: string): ProjectPreview | undefined {
    return this.all().find((x) => x.id === id);
  },
  /** Including what's in the trash, for the Trash list. */
  anyById(id: string): ProjectPreview | undefined {
    return projects.find((x) => x.id === id);
  },
  /** Removed for good. */
  purge(id: string) {
    projects = projects.filter((x) => x.id !== id);
    save();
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
