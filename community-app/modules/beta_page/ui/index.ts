/** The pilot program page, mounted by the app behind its switch. Anyone may open it, signed in or not. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'beta', screen: () => import('./Screen') },
    { path: 'pilot', screen: () => import('./Screen') },
  ],
};
