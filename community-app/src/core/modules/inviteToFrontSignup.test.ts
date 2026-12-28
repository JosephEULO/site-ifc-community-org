/** The Invite links open the main site's sign-up switch (invite_to_front_signup): one switch under Onboarding, in both Super Admin areas, starting off. */
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from './catalog';
import { gateOf } from './hierarchy';
import { MODULE_GROUPS } from './groups';

describe('invite_to_front_signup', () => {
  it('is registered, starts off, folds under Onboarding, and is in the catalog the data service and the Super Admin site read', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'invite_to_front_signup')?.label).toBe('Invite links open the main site’s sign-up');
    expect(MODULES_OFF_BY_DEFAULT.has('invite_to_front_signup')).toBe(true);
    expect(adminStore.isModuleOn('invite_to_front_signup')).toBe(false);
    expect(gateOf('invite_to_front_signup')).toBe('onboarding');
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('invite_to_front_signup'))?.id).toBe(MODULE_GROUPS.find((g) => g.moduleIds.includes('short_referral_links'))?.id);
    expect(buildModuleCatalog().modules.find((m) => m.id === 'invite_to_front_signup')).toMatchObject({ defaultOn: false, gate: 'onboarding' });
  });
});
