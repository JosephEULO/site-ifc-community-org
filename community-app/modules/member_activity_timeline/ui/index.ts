/**
 * Member activity timeline's pages. The app mounts each one behind the module's switch and its member level
 * (src/app/router.tsx, KitScreen), so a screen never checks either itself.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'timeline', screen: () => import('./Screen') },
    { path: 'timeline/:handle', screen: () => import('./Screen') },
  ],
};
