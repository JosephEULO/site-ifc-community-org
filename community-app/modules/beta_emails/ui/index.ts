/**
 * Pilot emails' page (Admin › Pilot emails), mounted by the app behind the module's switch and its member level
 * (src/app/router.tsx, KitScreen). The screen itself shows nothing but Not found to anyone who isn't the Super Admin.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'admin/beta-emails', screen: () => import('./Screen') }],
};
