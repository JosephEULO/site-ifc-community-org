/**
 * support_guide's pages. The app mounts each one behind the module's switch and its member level
 * (src/app/router.tsx, KitScreen), so a screen never checks either itself.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'support-guide', screen: () => import('./Screen') }, { path: 'support-guide/log', screen: () => import('./LogScreen') }],
};
