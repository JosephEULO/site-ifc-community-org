/** The Branded email layout switch (email_template_v2): one lab switch, in both Super Admin areas, starting off. */
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from './catalog';
import { gateOf, HIERARCHY } from './hierarchy';
import { MODULE_GROUPS } from './groups';

describe('email_template_v2', () => {
  it('is registered, starts off, and is in the catalog the data service and the Super Admin site read', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'email_template_v2')?.label).toBe('Branded email layout');
    expect(MODULES_OFF_BY_DEFAULT.has('email_template_v2')).toBe(true);
    expect(adminStore.isModuleOn('email_template_v2')).toBe(false);
    expect(HIERARCHY.email_template_v2.level).toBe('lab');
    expect(gateOf('email_template_v2')).toBeNull();
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('email_template_v2'))?.id).toBe('outreach');
    expect(buildModuleCatalog().modules.find((m) => m.id === 'email_template_v2')).toMatchObject({ defaultOn: false, level: 'lab', gate: null });
  });
});
