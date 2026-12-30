/** Self-tape uploads' pages, mounted by the app behind its switch (and Casting calls') and its member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'self-tapes', screen: () => import('./Screen') },
    { path: 'self-tapes/call/:id', screen: () => import('./CallTapes') },
  ],
};
