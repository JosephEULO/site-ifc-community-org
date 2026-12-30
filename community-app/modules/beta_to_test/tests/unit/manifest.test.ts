/** beta_to_test's manifest: a feature of Pilot HQ that starts off, open to every member, with its own two tables. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('beta_to_test manifest', () => {
  it('starts off, sits under Pilot HQ and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('beta_hq');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['beta_to_test_items', 'beta_to_test_results']);
  });
});
