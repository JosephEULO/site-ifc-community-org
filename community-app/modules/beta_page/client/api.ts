/** The pilot program page's call to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type PhaseId = 'desktop' | 'mobile' | 'tablet' | 'release_candidate';
export interface PilotInfo {
  phases: { id: PhaseId; device: string | null; starts_on: string; ends_on: string }[];
  current_phase: PhaseId | null;
  founding_cutoff: string;
  points: Record<string, number>;
  boosts: Record<string, number>;
  to_test_daily_cap: number;
  steps: { points: number[]; base: { founding: number; pilot: number }; caps: { founding: number; pilot: number }; bonus_every: number; max_bonus: number };
}

export async function getInfo(): Promise<PilotInfo | null> {
  const r = await call<PilotInfo>('/m/beta-page/info');
  return r.ok ? r.value : null;
}
