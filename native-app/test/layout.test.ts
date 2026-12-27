import { describe, expect, it } from 'vitest';
import { columnsFor, listWidth, navPlace, NO_INSETS, pickLayout, RAIL, steadySize } from '@/core/layout';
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
    const list = listWidth({ width: 816, height: 616 }, NO_INSETS, 'side', { width: 24, height: 616 });
    expect(RAIL + list).toBe(816 / 2 - 12);
  });
  it('columns are always even', () => { for (let w = 200; w < 1400; w += 7) expect(columnsFor(w) % 2).toBe(0); });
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
