/**
 * The Projects page's demo data (Joey's mockup 08, 2026-11-16): stage, genre, format, place and needs per project,
 * Interested follows, saved projects and Featured picks, kept in this browser. The live site keeps them in Supabase
 * (20261117010000_projects_directory.sql).
 */
import type { NeedKey, ProjectFormat, StageKey } from './types';

const KEY = 'ifc-demo-projects-dir-v1';

export interface StoredDetails { stageKey: StageKey; genre: string; format: ProjectFormat; location: string; needs: NeedKey[] }
export interface ProjectsDirState {
  details: Record<string, StoredDetails>;
  /** projectId -> member ids following it. */
  follows: Record<string, string[]>;
  /** memberId -> saved project ids. */
  saved: Record<string, string[]>;
  /** Staff picks in order; null until someone picks (the demo's own picks show meanwhile). */
  featured: string[] | null;
  /** Member projects (file 55): when each member started their projects, for the daily limit. */
  started: Record<string, string[]>;
  /** Project reports, open and closed. */
  reports: StoredProjectReport[];
  /** projectId -> when a moderator hid it. */
  hidden: Record<string, string>;
}

export interface StoredProjectReport {
  id: string; projectId: string; reporterId: string; reason: string; note: string;
  status: 'open' | 'dismissed' | 'actioned'; createdAt: string; resolvedAt?: string; resolvedBy?: string;
}

const sample = (): ProjectsDirState => ({
  details: {
    pr2: { stageKey: 'production', genre: 'Drama', format: 'Short', location: 'Newark, NJ', needs: ['crew'] },
    pr3: { stageKey: 'pre_production', genre: 'Anthology', format: 'Anthology', location: 'Ocean City, NJ', needs: ['crew', 'locations'] },
    pr4: { stageKey: 'development', genre: 'Drama', format: 'Short', location: 'Brooklyn, NY', needs: ['cast', 'collaborators'] },
  },
  follows: { pr2: ['m-rosa', 'm-sam'], pr4: ['m-maya'] }, saved: {}, featured: null, started: {}, reports: [], hidden: {},
});

let state: ProjectsDirState | null = null;

export function projectsDirState(): ProjectsDirState {
  if (state) return state;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    state = raw ? { ...sample(), ...(JSON.parse(raw) as Partial<ProjectsDirState>) } : sample();
  } catch {
    state = sample();
  }
  return state;
}

export function saveProjectsDirState(patch: Partial<ProjectsDirState>) {
  state = { ...projectsDirState(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: keep it in memory */ }
}

export function resetDemoProjectsDir() {
  state = null;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Why a project is out of sight: a report waits for a moderator, or a moderator hid it (file 55's rule). */
export function projectReviewStateOf(projectId: string): 'in_review' | 'hidden' | null {
  const st = projectsDirState();
  if (st.hidden[projectId]) return 'hidden';
  return st.reports.some((r) => r.projectId === projectId && r.status === 'open') ? 'in_review' : null;
}

/** Whether a project shows to this member: always to its owner and moderators, to others unless it waits for a moderator. */
export function projectShownTo(project: { id: string; ownerId: string }, memberId: string | null, isModerator: boolean): boolean {
  return isModerator || (memberId !== null && project.ownerId === memberId) || projectReviewStateOf(project.id) === null;
}
