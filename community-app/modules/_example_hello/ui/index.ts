/**
 * example_hello's one page. As a test-only sample it is never mounted in the app (moduleUi.generated.ts leaves samples
 * out); a real module's pages are mounted behind its switch and member level.
 */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [{ path: 'example-hello', screen: () => import('./Screen') }],
};
