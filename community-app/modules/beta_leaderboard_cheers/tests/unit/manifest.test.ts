/** beta_leaderboard_cheers's manifest: starts off, says who can use it. (Unit tests for the module's own logic go here too.) */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_leaderboard_cheers manifest', () => {
  it('starts off and has a member level', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toBeTruthy();
  });
});
