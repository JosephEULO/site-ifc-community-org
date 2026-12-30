/**
 * resume_builder's page, Profile › Résumé. The app mounts it behind the module's switch (and its parent, Members) and its
 * member level (src/app/router.tsx, KitScreen). A shared résumé is a page the data service serves itself.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'resume', screen: () => import('./Screen') }],
};
