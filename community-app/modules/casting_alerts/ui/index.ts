/** Casting alerts' page, mounted by the app behind its switch (and Casting calls') and its member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'casting-alerts', screen: () => import('./Screen') }],
};
