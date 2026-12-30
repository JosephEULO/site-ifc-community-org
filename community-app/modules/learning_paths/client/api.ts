/** learning_paths' calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type StepKind = 'resource' | 'event' | 'challenge' | 'video' | 'lesson';
export type PathLevel = 'beginner' | 'intermediate' | 'advanced';

export interface PathSummary {
  id: string; slug: string; title: string; summary: string; level: PathLevel; status: 'draft' | 'published'; sort: number;
  steps: number; done: number; startedAt: string | null; completedAt: string | null;
  started?: number; finished?: number;
}
export interface Step { id?: string; position?: number; kind: StepKind; title: string; refId?: string | null; url?: string | null; body?: string; done?: boolean }

const BASE = '/m/learning-paths';

export const listPaths = () => call<{ paths: PathSummary[] }>(`${BASE}/paths`);
export const getPath = (slug: string) => call<{ path: PathSummary; steps: Step[] }>(`${BASE}/paths/${encodeURIComponent(slug)}`);
export const startPath = (slug: string) => call<{ startedAt: string }>(`${BASE}/paths/${encodeURIComponent(slug)}/start`, { method: 'POST', body: {} });
export const tickStep = (id: string, done: boolean) => call<{ done: boolean; completedAt: string | null }>(`${BASE}/steps/${encodeURIComponent(id)}/done`, { method: 'POST', body: { done } });

export const listManaged = () => call<{ paths: PathSummary[] }>(`${BASE}/manage`);
export const createPath = (p: Partial<PathSummary>) => call<{ id: string; slug: string }>(`${BASE}/manage/paths`, { method: 'POST', body: p });
export const updatePath = (id: string, p: Partial<PathSummary>) => call<{ ok: true }>(`${BASE}/manage/paths/${encodeURIComponent(id)}`, { method: 'PUT', body: p });
export const removePath = (id: string) => call<{ ok: true }>(`${BASE}/manage/paths/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const saveSteps = (id: string, steps: Step[]) => call<{ ids: string[] }>(`${BASE}/manage/paths/${encodeURIComponent(id)}/steps`, { method: 'PUT', body: { steps } });

/** Where a step that points at something members already have opens. */
export function stepHref(s: Step): string | null {
  if (s.kind === 'event' && s.refId) return `/events/${encodeURIComponent(s.refId)}`;
  if (s.kind === 'challenge' && s.refId) return `/challenges/${encodeURIComponent(s.refId)}`;
  if (s.kind === 'resource' && s.refId) return `/resources?item=${encodeURIComponent(s.refId)}`;
  if (s.kind === 'video' && s.url) return s.url;
  return null;
}
