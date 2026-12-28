/**
 * Which layout to draw, from the size of the window alone. No phone names and no guesses about the device: a Duo, a Fold,
 * a tablet and a phone in split screen all come through here. Pure functions, tested in test/layout.test.ts.
 */
export type Layout = 'compact' | 'short' | 'wide' | 'two-pane' | 'book' | 'laptop';
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Size { width: number; height: number }
export interface Rect extends Size { x: number; y: number }
/** The strip across the window that a half-folded phone can't use: tall for a book, wide for a laptop. Null while flat. */
export type Fold = Rect | null;

export const RAIL = 84;
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** width and height: the usable window, after the safe areas. */
export function pickLayout({ width, height, fold = null }: Size & { fold?: Size | null }): Layout {
  if (fold) return fold.height > fold.width ? 'book' : 'laptop';
  if (height < 480) return 'short';
  if (width >= 800) return 'two-pane';
  if (width >= 600) return 'wide';
  return 'compact';
}

/** Kept clear at the bend. Phones often report a line with no width at all, and a finger needs room beside a crease. */
const CLEAR = { book: 24, laptop: 48 };
const SMALLEST_HALF = 240;
/**
 * The bend to lay out around, from what the phone reports in window coordinates. It has to run the whole way across, and
 * leave a usable half on each side: a sliver of the app past the bend (split screen) is better drawn as one flat window.
 */
export function foldIn(window: Size, bends: readonly Rect[]): Fold {
  for (const b of bends) {
    if (b.height > b.width) {
      const width = Math.max(b.width, CLEAR.book), x = b.x + (b.width - width) / 2;
      if (b.height >= window.height * 0.9 && x >= SMALLEST_HALF && window.width - x - width >= SMALLEST_HALF) return { x, y: 0, width, height: window.height };
    } else {
      const height = Math.max(b.height, CLEAR.laptop), y = b.y + (b.height - height) / 2;
      if (b.width >= window.width * 0.9 && y >= SMALLEST_HALF && window.height - y - height >= SMALLEST_HALF) return { x: 0, y, width: window.width, height };
    }
  }
  return null;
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
  return Math.round((fold ? fold.x : window.width / 2) - insets.left - rail);
}

/** Columns of cards: always even, so a card never sits across the fold. */
export function columnsFor(width: number): 2 | 4 { return width >= 700 ? 4 : 2; }

/** The keyboard opening makes some windows shorter. That is not a fold or a turn, so the layout keeps the size it had. */
export function steadySize(before: Size, now: Size, keyboardOpen: boolean): Size {
  return keyboardOpen && now.width === before.width && now.height < before.height ? before : now;
}
