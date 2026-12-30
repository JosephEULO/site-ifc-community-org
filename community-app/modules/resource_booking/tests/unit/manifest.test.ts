/** resource_booking's manifest and its local-time helper. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { localToUtc } from '../../client/api';

describe('resource_booking manifest', () => {
  it('starts off, is for every member and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['resource_booking_resources', 'resource_booking_requests']);
    expect(manifest.migrations.block).toEqual([140, 149]);
  });

  it('turns a day and a time in the member’s time zone into a UTC moment', () => {
    expect(localToUtc('2027-01-09', '14:30')).toBe(new Date(2027, 0, 9, 14, 30).toISOString());
    expect(localToUtc('2027-01-09', '')).toBeNull();
    expect(localToUtc('9 Jan', '14:30')).toBeNull();
  });
});
