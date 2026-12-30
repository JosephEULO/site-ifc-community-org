/**
 * table_reads's pages: the list of upcoming table reads and one table read (an event's id). The app mounts each behind
 * the module's switch (and its parent, Events) and its member level (src/app/router.tsx, KitScreen).
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'table-reads', screen: () => import('./Screen') },
    { path: 'table-reads/:eventId', screen: () => import('./ReadScreen') },
  ],
};
