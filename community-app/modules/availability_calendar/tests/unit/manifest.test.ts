/** availability_calendar's manifest and its date rules (worker/ranges.js, shared with the data service). */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { addDays, freeFor, isDay, normalize, summaryOf } from '../../worker/ranges.js';

describe('availability_calendar manifest', () => {
  it('starts off, folds under Actors & Crew, is for Talent, Creator and Studio, and names its table and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('talent');
    expect(manifest.group).toBe('people');
    expect(manifest.level).toEqual({ pick: ['talent', 'creator', 'studio'], below: 'view' });
    expect(manifest.tables).toEqual(['availability_ranges']);
    expect(manifest.migrations.block).toEqual([130, 139]);
  });
});

const T = '2027-03-10';
const r = (starts_on: string, ends_on: string, state: 'available' | 'booked', note = '') => ({ starts_on, ends_on, state, note });

describe('date ranges', () => {
  it('knows a real day', () => {
    expect(isDay('2027-02-28')).toBe(true);
    expect(isDay('2027-02-30')).toBe(false);
    expect(isDay('2027-2-3')).toBe(false);
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('merges overlapping and touching ranges of the same kind', () => {
    const out = normalize([r('2027-03-12', '2027-03-15', 'available'), r('2027-03-14', '2027-03-20', 'available'), r('2027-03-21', '2027-03-22', 'available')], T);
    expect(out.ranges).toEqual([r('2027-03-12', '2027-03-22', 'available')]);
  });

  it('lets Booked win where it overlaps Available', () => {
    const out = normalize([r('2027-03-12', '2027-03-20', 'available'), r('2027-03-15', '2027-03-16', 'booked', 'Shoot')], T);
    expect(out.ranges).toEqual([r('2027-03-12', '2027-03-14', 'available'), r('2027-03-15', '2027-03-16', 'booked', 'Shoot'), r('2027-03-17', '2027-03-20', 'available')]);
  });

  it('drops ranges that have ended and keeps one that is under way', () => {
    const out = normalize([r('2027-03-01', '2027-03-05', 'available'), r('2027-03-08', '2027-03-11', 'booked')], T);
    expect(out.ranges).toEqual([r('2027-03-08', '2027-03-11', 'booked')]);
  });

  it('refuses a range that ends before it starts, a bad date, an unknown kind and one too far ahead', () => {
    expect(normalize([r('2027-03-12', '2027-03-11', 'available')], T).problems).toEqual(['Each range starts before it ends.']);
    expect(normalize([r('2027-13-01', '2027-13-02', 'available')], T).problems).toEqual(['Choose a start and an end date for each range.']);
    expect(normalize([{ starts_on: '2027-03-12', ends_on: '2027-03-12', state: 'maybe' }], T).problems).toEqual(['Mark each range Available or Booked.']);
    expect(normalize([r('2027-03-12', '2030-01-01', 'available')], T).problems).toEqual(['Ranges can reach up to two years ahead.']);
    expect(normalize('nope', T).problems).toBeTruthy();
  });

  it('is free only when one Available range covers every day and no Booked range touches them', () => {
    const list = [r('2027-03-12', '2027-03-20', 'available'), r('2027-03-25', '2027-03-26', 'booked')];
    expect(freeFor(list, '2027-03-13', '2027-03-15')).toBe(true);
    expect(freeFor(list, '2027-03-19', '2027-03-22')).toBe(false);
    expect(freeFor([...list, r('2027-03-14', '2027-03-14', 'booked')], '2027-03-13', '2027-03-15')).toBe(false);
  });

  it('sums up the next 90 days with the next free day', () => {
    const s = summaryOf([r('2027-03-08', '2027-03-11', 'available'), r('2027-09-01', '2027-09-02', 'available')], T);
    expect(s.next_available).toBe(T);
    expect(s.ranges).toHaveLength(1);
  });
});
