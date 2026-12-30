/** The IndieMDb connector's one page: signing in to IndieMDb with the community account. Mounted behind its switch. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'indiemdb/sign-in', screen: () => import('./Screen') }],
};
