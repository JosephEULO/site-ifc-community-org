/**
 * availability_calendar's page, Profile › Availability. The app mounts it behind the module's switch (and its parent,
 * Actors & Crew) and its member level (src/app/router.tsx, KitScreen), so the screen never checks either itself.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'availability', screen: () => import('./Screen') }],
};
