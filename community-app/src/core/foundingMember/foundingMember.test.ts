/** The Founding Member badge switch (R-001) and its rule: registered in both Super Admin areas, starting off; the cutoff is midnight on Jan 1, 2027 at UTC-5. */
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { gateOf } from '@/core/modules/hierarchy';
import { MODULE_GROUPS } from '@/core/modules/groups';
import { FOUNDING_CUTOFF, isFoundingMember, showsFoundingBadge } from '.';

describe('founding_member_badge', () => {
  it('is registered, starts off, sits under Profiles in People, and is in the catalog', () => {
    adminStore.replaceModules({});
    expect(COMMUNITY_MODULES.find((m) => m.id === 'founding_member_badge')?.label).toBe('Founding Member badge');
    expect(MODULES_OFF_BY_DEFAULT.has('founding_member_badge')).toBe(true);
    expect(adminStore.isModuleOn('founding_member_badge')).toBe(false);
    expect(gateOf('founding_member_badge')).toBe(null);
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('founding_member_badge'))?.id).toBe('people');
    expect(buildModuleCatalog().modules.find((m) => m.id === 'founding_member_badge')).toMatchObject({ defaultOn: false, parent: 'core_profiles', gate: null });
  });

  it('shows only while the switch is on, and only for a Founding Member', () => {
    adminStore.replaceModules({});
    expect(showsFoundingBadge({ foundingMember: true })).toBe(false);
    adminStore.replaceModules({ founding_member_badge: true });
    expect(showsFoundingBadge({ foundingMember: true })).toBe(true);
    expect(showsFoundingBadge({ foundingMember: undefined })).toBe(false);
    adminStore.replaceModules({});
  });
});

describe('the cutoff', () => {
  it('is midnight on Jan 1, 2027 at UTC-5, compared as an instant whatever the offset', () => {
    expect(FOUNDING_CUTOFF).toBe('2027-01-01T05:00:00.000Z');
    expect(isFoundingMember('2027-01-01T04:59:59.999Z')).toBe(true);
    expect(isFoundingMember('2027-01-01T05:00:00.000Z')).toBe(false);
    expect(isFoundingMember('2026-12-31T23:59:59.999-05:00')).toBe(true);
    expect(isFoundingMember('2027-01-01T00:00:00.000-05:00')).toBe(false);
    expect(isFoundingMember('2027-01-01T00:00:00.000Z')).toBe(true);
    expect(isFoundingMember('2027-01-01T05:59:59.999+01:00')).toBe(true);
    expect(isFoundingMember('2027-01-01T06:00:00.000+01:00')).toBe(false);
    expect(isFoundingMember(null)).toBe(false);
    expect(isFoundingMember('2027-05-01T00:00:00.000Z', 'granted')).toBe(true);
    expect(isFoundingMember('2025-05-01T00:00:00.000Z', 'revoked')).toBe(false);
  });
});
