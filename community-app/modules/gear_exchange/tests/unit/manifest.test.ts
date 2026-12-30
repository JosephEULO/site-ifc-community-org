/** gear_exchange's manifest: starts off, every member once on, its two tables and its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('gear_exchange manifest', () => {
  it('starts off, is for every member and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['gear_exchange_items', 'gear_exchange_requests']);
    expect(manifest.migrations.block).toEqual([120, 129]);
  });
});
