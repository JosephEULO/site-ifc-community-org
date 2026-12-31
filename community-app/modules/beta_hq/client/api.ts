/** Pilot HQ's calls to the data service (its worker/routes.js and To test's progress), through the app's public door. */
import { call } from '@/core/public';

export type Device = 'desktop' | 'tablet' | 'mobile';
export interface PhaseInfo { id: 'desktop' | 'mobile' | 'tablet' | 'release_candidate'; device: Device | null; starts_on: string; ends_on: string }
export interface Step { step: number; kind: 'step' | 'bonus'; points: number; months: number; reached: boolean }
export interface Standing {
  stage: 'founding' | 'pilot'; base_steps: number; cap: number; steps: Step[]; step: number;
  next_step: number | null; next_kind: 'step' | 'bonus' | null; next_points: number | null; to_next: number; months: number;
}
export interface PilotMe {
  stage: 'founding' | 'pilot'; points_on: boolean; points: number | null; standing: Standing;
  boost_now: { phase: PhaseInfo | null; bug_bash: boolean; streak: boolean } | null;
  phase: PhaseInfo | null; next_phase: PhaseInfo | null;
}
export interface Progress { phase: { id: PhaseInfo['id']; device: Device | null } | null; total: number; done: Record<Device, number> }

export const hqApi = {
  async me(): Promise<PilotMe | null> {
    const r = await call<PilotMe>('/m/beta-hq/me');
    return r.ok ? r.value : null;
  },
  /** To test's progress for the phase shown now (null while To test is off or the call fails). */
  async progress(): Promise<Progress | null> {
    const r = await call<Progress>('/m/beta-to-test/progress');
    return r.ok ? r.value : null;
  },
};
export type HqApi = typeof hqApi;
