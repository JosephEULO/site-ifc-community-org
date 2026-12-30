/** self_tape_upload's manifest: starts off, under Casting calls, in Gigs, with its own tables and migration block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('self_tape_upload manifest', () => {
  it('starts off, needs Casting calls and says who can use it', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('casting');
    expect(manifest.group).toBe('work');
    expect(manifest.level.below).toBe('view');
    expect(manifest.tables.length).toBe(2);
  });
});
