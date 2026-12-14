/** The Chapter wall switch (chapter_wall): one switch under Chapters, in both Super Admin areas, starting off. */
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from './catalog';
import { gateOf } from './hierarchy';
import { MODULE_GROUPS } from './groups';

describe('chapter_wall', () => {
  it('is registered, starts off, folds under Chapters, and is in the catalog the data service and the Super Admin site read', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'chapter_wall')?.label).toBe('Chapter wall');
    expect(MODULES_OFF_BY_DEFAULT.has('chapter_wall')).toBe(true);
    expect(adminStore.isModuleOn('chapter_wall')).toBe(false);
    expect(gateOf('chapter_wall')).toBe('chapters');
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('chapter_wall'))?.id).toBe(MODULE_GROUPS.find((g) => g.moduleIds.includes('chapter_rooms'))?.id);
    expect(buildModuleCatalog().modules.find((m) => m.id === 'chapter_wall')).toMatchObject({ defaultOn: false, gate: 'chapters' });
  });
});
