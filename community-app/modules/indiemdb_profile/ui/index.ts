/** Settings › IndieMDb: choosing to publish credits on IndieMDb. Mounted behind its switch and member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'indiemdb/profile', screen: () => import('./Screen') }],
};
