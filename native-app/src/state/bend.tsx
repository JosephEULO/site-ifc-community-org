/** Where a phone bends. Browsers can't say, so there is nothing to report here; bend.native.tsx answers on a phone. */
import { Fragment } from 'react';
import type { Rect } from '@/core/layout';

export const BendProvider = Fragment;
const NONE: readonly Rect[] = [];
export function useBends(): readonly Rect[] { return NONE; }
