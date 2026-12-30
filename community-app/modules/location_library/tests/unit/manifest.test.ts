/** location_library's manifest: starts off, every member once on, its two tables and its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('location_library manifest', () => {
  it('starts off, is for every member and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['location_library_places', 'location_library_saves']);
    expect(manifest.migrations.block).toEqual([110, 119]);
  });
});
