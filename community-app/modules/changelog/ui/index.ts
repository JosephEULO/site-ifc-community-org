/** The public /changelog, mounted by the app behind its switch. Anyone may open it, signed in or not. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'changelog', screen: () => import('./Screen') }],
};
