/** The leaderboard's page, mounted by the app behind its switch (and Pilot HQ's) and its member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'beta-hq/leaderboard', screen: () => import('./Screen') }],
};
