/** Pilot HQ's pages, mounted by the app behind its switch (and Pilot Builder points') and its member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'beta-hq', screen: () => import('./Hub') },
    { path: 'beta-hq/scorecard', screen: () => import('./Screen') },
  ],
};
