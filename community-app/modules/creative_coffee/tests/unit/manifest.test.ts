/** creative_coffee's manifest: starts off, every member once on, its three tables and its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('creative_coffee manifest', () => {
  it('starts off, is for every member and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['creative_coffee_members', 'creative_coffee_rounds', 'creative_coffee_pairs']);
    expect(manifest.migrations.block).toEqual([170, 179]);
  });
});
