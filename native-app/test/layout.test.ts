import { describe, expect, it } from 'vitest';
import { columnsFor, foldIn, listWidth, navPlace, NO_INSETS, pickLayout, RAIL, steadySize } from '@/core/layout';
import { SIZES } from './sizes';

describe('which layout a window gets', () => {
  it.each(SIZES)('%s, %i by %i: %s', (_n, width, height, layout) => expect(pickLayout({ width, height })).toBe(layout));
  it('half folded: a tall bend is a book, a wide one a laptop, whatever the size', () => {
    expect(pickLayout({ width: 951, height: 585, fold: { width: 24, height: 585 } })).toBe('book');
    expect(pickLayout({ width: 669, height: 867, fold: { width: 669, height: 24 } })).toBe('laptop');
  });
});
describe('nothing lies on the fold', () => {
  it.each(SIZES.filter((s) => s[3] === 'two-pane' && s[1] < 1100))('%s: the seam is the middle of the window', (_n, width, height) => {
    expect(RAIL + listWidth({ width, height }, NO_INSETS, 'side')).toBe(Math.round(width / 2));
  });
  it('a strip on the left moves the list, not the seam', () => {
    const insets = { ...NO_INSETS, left: 84 };
    expect(84 + RAIL + listWidth({ width: 951, height: 585 }, insets, 'side')).toBe(476);
  });
  it('half folded, both halves stop before the bend', () => {
    const list = listWidth({ width: 816, height: 616 }, NO_INSETS, 'side', { x: 396, y: 0, width: 24, height: 616 });
    expect(RAIL + list).toBe(816 / 2 - 12);
  });
  it('columns are always even', () => { for (let w = 200; w < 1400; w += 7) expect(columnsFor(w) % 2).toBe(0); });
});
describe('where a phone says it bends', () => {
  const wide = { width: 951, height: 585 }, tall = { width: 669, height: 867 };
  it('says nothing: flat, so a phone that can’t fold is laid out as before', () => expect(foldIn({ width: 440, height: 956 }, [])).toBeNull());
  it('a line with no width still gets room on both sides', () => {
    expect(foldIn(wide, [{ x: 475.5, y: 0, width: 0, height: 585 }])).toEqual({ x: 463.5, y: 0, width: 24, height: 585 });
    expect(foldIn(tall, [{ x: 0, y: 433.5, width: 669, height: 0 }])).toEqual({ x: 0, y: 409.5, width: 669, height: 48 });
  });
  it('a real gap wider than that is kept whole', () => expect(foldIn({ width: 1114, height: 720 }, [{ x: 540, y: 0, width: 34, height: 720 }])).toEqual({ x: 540, y: 0, width: 34, height: 720 }));
  it('a bend off the middle moves the seam to it', () => {
    const fold = foldIn({ width: 800, height: 616 }, [{ x: 480, y: 0, width: 0, height: 616 }])!;
    expect(RAIL + listWidth({ width: 800, height: 616 }, NO_INSETS, 'side', fold)).toBe(468);
  });
  it('is left alone where a half would be too small, or it doesn’t cross the window', () => {
    expect(foldIn({ width: 600, height: 616 }, [{ x: 500, y: 0, width: 0, height: 616 }])).toBeNull();
    expect(foldIn(wide, [{ x: 475, y: 0, width: 0, height: 300 }])).toBeNull();
    expect(foldIn(tall, [{ x: 475, y: 0, width: 0, height: 585 }])).toBeNull(); // the phone was turned; the old answer no longer fits
  });
  it('a phone that folds top to bottom becomes a laptop', () => {
    const size = { width: 412, height: 915 }, fold = foldIn(size, [{ x: 0, y: 457, width: 412, height: 0 }]);
    expect(pickLayout({ ...size, fold })).toBe('laptop');
  });
});
describe('the menu', () => {
  it('sits low on narrow windows and at the side on wide or short ones', () => {
    expect((['compact', 'wide', 'laptop'] as const).map((l) => navPlace(l))).toEqual(['bottom', 'bottom', 'bottom']);
    expect((['short', 'two-pane', 'book'] as const).map((l) => navPlace(l))).toEqual(['side', 'side', 'side']);
    expect(navPlace('two-pane', true)).toBe('system');
  });
});
describe('the keyboard is not a fold', () => {
  const closed = { width: 416, height: 657 };
  it('keeps the size while someone types', () => expect(steadySize(closed, { width: 416, height: 340 }, true)).toBe(closed));
  it('still follows a real fold while someone types', () => expect(steadySize(closed, { width: 816, height: 616 }, true)).toEqual({ width: 816, height: 616 }));
  it('follows any change when nobody types', () => expect(steadySize(closed, { width: 416, height: 340 }, false)).toEqual({ width: 416, height: 340 }));
});
