/** beta_leaderboard's manifest: module under beta_hq, off to start, open to every member, no tables of its own. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_leaderboard manifest', () => {
  it('starts off, sits where it should and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('module');
    expect(manifest.parent).toBe("beta_hq");
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual([]);
  });
});
