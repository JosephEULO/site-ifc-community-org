/** masterclasses' pages, mounted by the app behind the switch (and its parent, events) and the member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'learn/masterclasses', screen: () => import('./MasterclassesScreen') },
    { path: 'learn/masterclasses/manage', screen: () => import('./ManageScreen') },
  ],
};
