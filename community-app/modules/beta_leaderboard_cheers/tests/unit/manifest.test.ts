/** beta_leaderboard_cheers's manifest: feature under beta_hq (its routes also check beta_leaderboard), off to start, open to every member, with its own tables. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_leaderboard_cheers manifest', () => {
  it('starts off, sits where it should and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe("beta_hq");
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['beta_cheers']);
  });
});
