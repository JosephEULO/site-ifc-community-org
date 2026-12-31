/** beta_hq's manifest: starts off, open to every member, under Pilot Builder points, no tables of its own. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_hq manifest', () => {
  it('starts off and needs Pilot Builder points', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.parent).toBe('beta_builder_scorecard');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect('tables' in manifest).toBe(false);
  });
});
