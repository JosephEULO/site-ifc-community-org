import { describe, expect, it } from 'vitest';
import { countdown } from './countdown';

// Local times, so the test reads the same in any time zone.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('countdown (cinematic event page)', () => {
  const start = at(2026, 12, 9, 18, 30).toISOString();

  it('counts calendar days before the day', () => {
    expect(countdown(start, undefined, at(2026, 11, 29, 21))).toEqual({ kind: 'days', days: 10 });
    expect(countdown(start, undefined, at(2026, 12, 7, 23, 59))).toEqual({ kind: 'days', days: 2 });
  });

  it('says Tomorrow the day before, and Tonight on the day for an evening start', () => {
    expect(countdown(start, undefined, at(2026, 12, 8, 1))).toEqual({ kind: 'tomorrow' });
    expect(countdown(start, undefined, at(2026, 12, 9, 9))).toEqual({ kind: 'today', evening: true });
    expect(countdown(at(2026, 12, 9, 10).toISOString(), undefined, at(2026, 12, 9, 8))).toEqual({ kind: 'today', evening: false });
  });

  it('is "now" while it runs, then nothing', () => {
    expect(countdown(start, undefined, at(2026, 12, 9, 19))).toEqual({ kind: 'now' });
    expect(countdown(start, undefined, at(2026, 12, 9, 22))).toBeNull();
    const end = at(2026, 12, 11, 17).toISOString();
    expect(countdown(start, end, at(2026, 12, 10, 12))).toEqual({ kind: 'now' });
    expect(countdown(start, end, at(2026, 12, 11, 18))).toBeNull();
  });

  it('ignores a date it cannot read', () => {
    expect(countdown('not a date', undefined, at(2026, 12, 1))).toBeNull();
  });
});
