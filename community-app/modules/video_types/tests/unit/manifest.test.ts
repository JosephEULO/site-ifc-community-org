/** video_types: starts off, for every member level, and needs nothing in the database. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('video_types', () => {
  it('starts off, for every member level, with no tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual([]);
  });
});
