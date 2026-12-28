/** The Green Rooms and Collective Fellow switches (R-001): registered like invite_request_credit, in both Super Admin areas, starting off. */
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from './catalog';
import { gateOf } from './hierarchy';
import { MODULE_GROUPS } from './groups';

describe('green_rooms and collective_fellow', () => {
  it('green_rooms is registered, starts off, sits under Spaces in Meetups, and is in the catalog', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'green_rooms')?.label).toBe('Green Rooms');
    expect(MODULES_OFF_BY_DEFAULT.has('green_rooms')).toBe(true);
    expect(adminStore.isModuleOn('green_rooms')).toBe(false);
    expect(gateOf('green_rooms')).toBe(null);
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('green_rooms'))?.id).toBe('rooms_events');
    expect(buildModuleCatalog().modules.find((m) => m.id === 'green_rooms')).toMatchObject({ defaultOn: false, parent: 'core_spaces', gate: null });
  });

  it('collective_fellow is registered, starts off, folds under Badges, and is in the catalog', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'collective_fellow')?.label).toBe('Collective Fellow badges');
    expect(MODULES_OFF_BY_DEFAULT.has('collective_fellow')).toBe(true);
    expect(adminStore.isModuleOn('collective_fellow')).toBe(false);
    expect(gateOf('collective_fellow')).toBe('badges');
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('collective_fellow'))?.id).toBe('people');
    expect(buildModuleCatalog().modules.find((m) => m.id === 'collective_fellow')).toMatchObject({ defaultOn: false, gate: 'badges' });
  });
});
