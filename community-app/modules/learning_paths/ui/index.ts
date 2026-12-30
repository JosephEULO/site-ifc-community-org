/** learning_paths' pages, mounted by the app behind the switch (and its parent, lab_applications) and the member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'learn/paths', screen: () => import('./PathsScreen') },
    { path: 'learn/paths/manage', screen: () => import('./ManageScreen') },
    { path: 'learn/paths/:slug', screen: () => import('./PathScreen') },
  ],
};
