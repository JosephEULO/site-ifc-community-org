import { describe, expect, it } from 'vitest';
import { countdown, weighted, initials, fmtWhen } from '../lib/format';
import { parseRoute } from '../App';

describe('format', () => {
  it('counts down in days and clock time', () => {
    expect(countdown(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000)).toBe('02d 03:04:05');
    expect(countdown(-5)).toBe('00d 00:00:00');
  });
  it('weights scores out of 100 the same way the server does', () => {
    expect(weighted([{ key: 'a', weight: 40 }, { key: 'b', weight: 35 }, { key: 'c', weight: 25 }], { a: 8, b: 7, c: 9 })).toBe(79);
  });
  it('makes initials for rounded-square avatars', () => { expect(initials('Paper Lantern Films')).toBe('PL'); expect(initials('')).toBe('?'); });
  it('shows times in Eastern', () => { expect(fmtWhen('2026-12-05T00:00:00Z')).toBe('Fri, Dec 4, 7:00 PM ET'); });
  it('reads plain #names as views', () => {
    expect(parseRoute('#script')).toEqual({ view: 'hub', kind: 'script' });
    expect(parseRoute('#c-cold-open-72')).toEqual({ view: 'challenge', slug: 'cold-open-72' });
    expect(parseRoute('')).toEqual({ view: 'hub', kind: 'film' });
  });
});
