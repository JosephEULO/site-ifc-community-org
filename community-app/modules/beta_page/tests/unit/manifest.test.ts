/** beta_page's manifest: starts off, open to everyone, no tables. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_page manifest', () => {
  it('starts off and has a member level', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect('tables' in manifest).toBe(false);
  });
});
