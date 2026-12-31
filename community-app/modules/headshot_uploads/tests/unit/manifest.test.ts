/** headshot_uploads (PROFILE-PHOTOS-001): a switch only, under Profiles, off until the Super Admin turns it on. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('headshot_uploads', () => {
  it('starts off, for every member level, with no tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('core_profiles');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual([]);
  });
});
