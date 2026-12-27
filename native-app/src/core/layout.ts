/**
 * Which layout to draw, from the size of the window alone. No phone names and no guesses about the device: a Duo, a Fold,
 * a tablet and a phone in split screen all come through here. Pure functions, tested in test/layout.test.ts.
 */
export type Layout = 'compact' | 'short' | 'wide' | 'two-pane' | 'book' | 'laptop';
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Size { width: number; height: number }
/** The strip in the middle that a half-folded phone can't use: tall for a book, wide for a laptop. Null while flat. */
export type Fold = Size | null;

export const RAIL = 84;
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** width and height: the usable window, after the safe areas. */
export function pickLayout({ width, height, fold = null }: Size & { fold?: Fold }): Layout {
  if (fold) return fold.height > fold.width ? 'book' : 'laptop';
  if (height < 480) return 'short';
  if (width >= 800) return 'two-pane';
  if (width >= 600) return 'wide';
  return 'compact';
}

/** Where the app's own menu goes. 'system': the phone draws it (iOS), so the app leaves no room for one. */
export type NavPlace = 'bottom' | 'side' | 'system';
export function navPlace(layout: Layout, systemNav = false): NavPlace {
  if (systemNav) return 'system';
  return layout === 'short' || layout === 'two-pane' || layout === 'book' ? 'side' : 'bottom';
}

export const isTwoPane = (l: Layout) => l === 'two-pane' || l === 'book';

/**
 * How wide the list is beside the open item. Up to 1100 points the seam sits on the middle of the window, where a
 * foldable folds, so no word, face or button ever lies across it. Bigger tablets don't fold: the list stays readable.
 */
export function listWidth(window: Size, insets: Insets, nav: NavPlace, fold: Fold = null): number {
  const rail = nav === 'side' ? RAIL : 0;
  if (window.width >= 1100 && !fold) return 440;
  return Math.round(window.width / 2 - insets.left - rail - (fold ? fold.width / 2 : 0));
}

/** Columns of cards: always even, so a card never sits across the fold. */
export function columnsFor(width: number): 2 | 4 { return width >= 700 ? 4 : 2; }

/** The keyboard opening makes some windows shorter. That is not a fold or a turn, so the layout keeps the size it had. */
export function steadySize(before: Size, now: Size, keyboardOpen: boolean): Size {
  return keyboardOpen && now.width === before.width && now.height < before.height ? before : now;
}
