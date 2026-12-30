/** Pilot HQ › To test comments' manifest: a feature of Pilot HQ (it also needs To test on), starts off, its own table in its own block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_to_test_comments manifest', () => {
  it('is a feature of Pilot HQ that starts off', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('beta_hq');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
  });
  it('owns one table in block 0460–0469', () => {
    expect(manifest.tables).toEqual(['beta_to_test_comments']);
    expect(manifest.migrations.block).toEqual([460, 469]);
  });
});
