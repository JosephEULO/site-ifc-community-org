/** Window sizes for the preview page, from the design guide's test list. The app itself never sees these names. */
import type { Rect, Size } from '@/core/layout';
export type Device = 'duo' | 'fold' | 'iphone' | 'android' | 'screen';
export type Posture = 'closed' | 'open' | 'half';
export const DEVICES: { id: Device; label: string; folds: boolean }[] = [
  { id: 'duo', label: 'Duo', folds: true }, { id: 'fold', label: 'Fold', folds: true }, { id: 'iphone', label: 'iPhone', folds: false }, { id: 'android', label: 'Android', folds: false }, { id: 'screen', label: 'My screen', folds: false },
];
const SIZES: Record<Exclude<Device, 'screen'>, { closed: Size; closedTurned: Size; open?: Size; openTurned?: Size }> = {
  duo: { closed: { width: 382, height: 580 }, closedTurned: { width: 594, height: 368 }, open: { width: 951, height: 585 }, openTurned: { width: 669, height: 867 } },
  fold: { closed: { width: 416, height: 657 }, closedTurned: { width: 657, height: 416 }, open: { width: 816, height: 616 }, openTurned: { width: 616, height: 816 } },
  iphone: { closed: { width: 440, height: 956 }, closedTurned: { width: 956, height: 440 } },
  android: { closed: { width: 360, height: 780 }, closedTurned: { width: 780, height: 360 } },
};
export function windowFor(device: Exclude<Device, 'screen'>, posture: Posture, turned: boolean): Size & { bend: Rect | null } {
  const s = SIZES[device];
  const open = posture !== 'closed' && s.open && s.openTurned;
  const size = open ? (turned ? s.openTurned! : s.open!) : turned ? s.closedTurned : s.closed;
  return { ...size, bend: open && posture === 'half' ? (turned ? { x: 0, y: size.height / 2, width: size.width, height: 0 } : { x: size.width / 2, y: 0, width: 0, height: size.height }) : null };
}
