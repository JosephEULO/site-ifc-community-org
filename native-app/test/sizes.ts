/** The design guide's test sizes and the layout each should get. Also read by scripts/check-sizes.mjs. */
import type { Layout } from '@/core/layout';
export const SIZES: [name: string, width: number, height: number, layout: Layout][] = [
  ['Duo closed', 382, 580, 'compact'], ['Duo tent', 594, 368, 'short'], ['Duo open tall', 669, 867, 'wide'], ['Duo open wide', 951, 585, 'two-pane'], ['Duo open wide beside its strip', 867, 669, 'two-pane'], ['Duo split screen', 385, 571, 'compact'],
  ['Fold closed', 416, 657, 'compact'], ['Fold open wide', 816, 616, 'two-pane'], ['Fold open tall', 616, 816, 'wide'], ['Square foldable', 802, 802, 'two-pane'], ['Android phone', 360, 780, 'compact'], ['Android phone sideways', 780, 360, 'short'],
  ['iPhone', 440, 956, 'compact'], ['iPhone sideways', 956, 440, 'short'], ['iPad mini tall', 756, 1158, 'wide'], ['iPad mini wide', 1158, 756, 'two-pane'], ['iPad tall', 820, 1180, 'two-pane'], ['iPad Pro 11', 834, 1210, 'two-pane'], ['iPad Pro 13 wide', 1376, 1032, 'two-pane'],
];
