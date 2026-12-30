/**
 * collab_matching's pages, mounted by the app behind its switch (and its parent, Projects) and its member level.
 * /beginners-welcome is the list; /beginners-welcome/project/:id is the owner's page for one project.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'beginners-welcome', screen: () => import('./Screen') },
    { path: 'beginners-welcome/project/:id', screen: () => import('./OwnerScreen') },
  ],
};
