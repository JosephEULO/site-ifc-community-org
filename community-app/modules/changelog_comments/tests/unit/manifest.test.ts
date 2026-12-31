/** changelog_comments's manifest: feature under changelog, off to start, open to every member, with its own tables. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('changelog_comments manifest', () => {
  it('starts off, sits where it should and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe("changelog");
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['changelog_comments', 'changelog_claps', 'changelog_works']);
  });
});
