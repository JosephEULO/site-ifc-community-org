/** The leaderboard's calls to the data service (its worker/routes.js, cheers' and Top Builders' prefs), through the app's public door. */
import { call } from '@/core/public';

export type TabId = 'phase' | 'helpful' | 'collaborators' | 'community' | 'bugs' | 'all';
export const TABS: readonly TabId[] = ['phase', 'helpful', 'collaborators', 'community', 'bugs', 'all'];
export interface Row { rank: number; profile_id: string; name: string; handle: string; points: number; me: boolean; cheers?: number }
export interface Board {
  tab: TabId; tabs: TabId[]; points_on: boolean; counts: boolean;
  phase: { id: 'desktop' | 'mobile' | 'tablet' | 'release_candidate'; device: string | null; starts_on: string; ends_on: string } | null;
  rows: Row[]; me: { rank: number; points: number } | null; hidden: boolean;
  cheers_on: boolean; cheered_today: { profile_id: string; name: string } | null;
}
export type Outcome = { ok: true } | { ok: false; message: string };

const outcome = (r: { ok: boolean; error?: { errors: string[] } }): Outcome => (r.ok ? { ok: true } : { ok: false, message: r.error?.errors[0] ?? '' });

export const boardApi = {
  async board(tab: TabId): Promise<Board | null> {
    const r = await call<Board>(`/m/beta-leaderboard/board?tab=${tab}`);
    return r.ok ? r.value : null;
  },
  async cheer(to: string): Promise<Outcome> {
    return outcome(await call('/m/beta-leaderboard-cheers/cheers', { method: 'POST', body: { to } }));
  },
  async takeBack(): Promise<Outcome> {
    return outcome(await call('/m/beta-leaderboard-cheers/cheers/today', { method: 'DELETE' }));
  },
  /** Leave the leaderboard (and Top Builders), or come back: the scorecard's own setting. */
  async setHidden(hidden: boolean): Promise<Outcome> {
    return outcome(await call('/builder/me/prefs', { method: 'PUT', body: { hide_from_top: hidden } }));
  },
};
export type BoardApi = typeof boardApi;
