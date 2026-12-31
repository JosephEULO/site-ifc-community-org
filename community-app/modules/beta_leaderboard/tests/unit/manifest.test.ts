/** beta_leaderboard's manifest: feature under beta_hq (so Pilot HQ off turns it off in the app too, QA #195), off to start,
 * open to every member, no tables of its own. src/core/modules/nested.test.ts checks that every feature follows its parent. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_leaderboard manifest', () => {
  it('starts off, sits where it should and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe("beta_hq");
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual([]);
  });
});
