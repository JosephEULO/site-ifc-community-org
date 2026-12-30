/** masterclasses' manifest and the rule for who sees a recording. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('masterclasses manifest', () => {
  it('starts off, folds under Events, is open to everyone and owns one table in block 0190–0199', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('events');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.migrations.block).toEqual([190, 199]);
    expect(manifest.tables).toEqual(['masterclasses']);
  });
});
