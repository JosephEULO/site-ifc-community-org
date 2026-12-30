/** beta_leaderboard_cheers's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export async function getStatus(): Promise<boolean> {
  const r = await call<{ ok: boolean }>('/m/beta-leaderboard-cheers/status');
  return r.ok && r.value.ok;
}
