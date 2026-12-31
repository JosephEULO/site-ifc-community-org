/** changelog's manifest: module, off to start, open to every member, with its own tables. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('changelog manifest', () => {
  it('starts off, sits where it should and lists its tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('module');
    expect(manifest.parent).toBe(null);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['changelog_items', 'changelog_links', 'changelog_prefs']);
  });
});
