/**
 * Where a real phone bends, asked of the phone through react-native-reserved-regions. This is the only file that uses it.
 * To take it out: delete this file and run `npm uninstall react-native-reserved-regions`; every phone then counts as flat.
 * The phone answers only while it is half folded, so a flat phone, open or closed, and one that can't fold give nothing.
 */
import type { ReactNode } from 'react';
import { ReservedRegionsProvider, useReservedRegions } from 'react-native-reserved-regions';
import type { Rect } from '@/core/layout';

export function BendProvider({ children }: { children?: ReactNode }) {
  return <ReservedRegionsProvider style={{ flex: 1 }}>{children}</ReservedRegionsProvider>;
}
/** Bends only. Camera holes come from the same place, but the safe edges already keep clear of those. */
export function useBends(): readonly Rect[] { return useReservedRegions().filter((r) => r.kind === 'division').map((r) => r.frame); }
