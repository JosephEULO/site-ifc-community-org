/** Pilot HQ › To test comments' page: one To test item and its thread. Mounted by the app behind its switch (and To test's) and its member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'beta-hq/to-test/:itemId', screen: () => import('./Screen') }],
};
