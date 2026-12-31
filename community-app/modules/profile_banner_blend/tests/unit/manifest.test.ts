/** profile_banner_blend's manifest: a feature of Profiles that starts off, open to every member, with one table of its own. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('profile_banner_blend manifest', () => {
  it('starts off, sits under Profiles and lists its table', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('core_profiles');
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['profile_banner_blend_settings']);
  });
});
