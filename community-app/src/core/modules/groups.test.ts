/** The grouped menu's groups (Joey, 2026-11-28): every switch in exactly one group, every menu page placed on both screen sizes. */
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { featureModules } from '@/core/modules/registry';
import { GROUP_ITEMS, NOTIFICATIONS_ITEM, TOP_BAR_ONLY, groupedStudioMenu } from '@/app/studio/studioMenu';
import { DESKTOP_MENU_GROUPS, GROUP_SWITCH_IDS, MODULE_GROUPS, PHONE_MENU_GROUPS, groupSwitchId } from './groups';

const allMenuIds = [...featureModules.map((m) => m.id), ...GROUP_ITEMS.map((m) => m.id), NOTIFICATIONS_ITEM.id].filter((id) => !TOP_BAR_ONLY.includes(id));

afterEach(() => {
  adminStore.setModule('grouped_menu', false);
  for (const id of GROUP_SWITCH_IDS) adminStore.setModule(id, !MODULES_OFF_BY_DEFAULT.has(id));
  adminStore.setModule('challenges', true);
});

describe('module groups', () => {
  it('Grouped menu starts off; the older group switches start on, the new Production and Learning ones off (R-001)', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('grouped_menu')).toBe(true);
    const NEW_OFF = ['group_production', 'group_learning'];
    for (const id of NEW_OFF) expect(GROUP_SWITCH_IDS).toContain(id);
    for (const id of GROUP_SWITCH_IDS) expect(MODULES_OFF_BY_DEFAULT.has(id), id).toBe(NEW_OFF.includes(id));
  });

  it('puts every switch in exactly one group, except Grouped menu and the group switches', () => {
    const grouped = MODULE_GROUPS.flatMap((g) => g.moduleIds);
    expect(new Set(grouped).size).toBe(grouped.length);
    const outside = COMMUNITY_MODULES.map((m) => m.id).filter((id) => !grouped.includes(id));
    expect(outside.sort()).toEqual(['grouped_menu', ...GROUP_SWITCH_IDS].sort());
    for (const id of GROUP_SWITCH_IDS) expect(COMMUNITY_MODULES.some((m) => m.id === id)).toBe(true);
  });

  it('places every menu page once on computers (option B, 7 headings) and on phones (option A, 5 headings)', () => {
    for (const defs of [DESKTOP_MENU_GROUPS, PHONE_MENU_GROUPS]) {
      const ids = defs.flatMap((g) => g.menuIds);
      expect(new Set(ids).size).toBe(ids.length);
      expect([...ids].sort()).toEqual([...allMenuIds].sort());
    }
    expect(DESKTOP_MENU_GROUPS.filter((g) => g.label).map((g) => g.label)).toEqual(['People', 'Meetups', 'Gigs', 'Showcase', 'Level-Up', 'You', 'Staff']);
    expect(PHONE_MENU_GROUPS.filter((g) => g.label).map((g) => g.label)).toEqual(['Community', 'Make & Gigs', 'Level-Up', 'You', 'Staff']);
  });

  it('a group switched off makes its modules count as off, keeps their own settings, and only while Grouped menu is on', () => {
    adminStore.setModule('challenges', true);
    adminStore.setModule(groupSwitchId('showcase'), false);
    expect(adminStore.isModuleOn('challenges')).toBe(true); // Grouped menu still off: groups do nothing
    adminStore.setModule('grouped_menu', true);
    expect(adminStore.isModuleOn('challenges')).toBe(false);
    expect(adminStore.isModuleSwitchOn('challenges')).toBe(true);
    expect(adminStore.isModuleOn('projects')).toBe(true); // another group
    adminStore.setModule(groupSwitchId('showcase'), true);
    expect(adminStore.isModuleOn('challenges')).toBe(true);
  });

  it('leaves Messages and Notifications out of the menu on computers and phones (Joey, 2026-12-03): they live in the top bar', () => {
    for (const variant of ['desktop', 'phone'] as const) {
      const ids = groupedStudioMenu(featureModules, true, variant).flatMap((g) => g.items.map((m) => m.id));
      expect(ids).not.toContain('messages');
      expect(ids).not.toContain('notifications');
      expect(ids).toContain('saved');
    }
  });

  it('shows a page in no group under More, so a new module never disappears', () => {
    const stray = { id: 'brand-new', label: 'Brand new', path: '/new', icon: 'spark' as const, enabled: true, status: 'live-demo' as const };
    const feed = featureModules.find((m) => m.id === 'feed')!;
    for (const variant of ['desktop', 'phone'] as const) {
      const groups = groupedStudioMenu([feed, stray], false, variant);
      expect(groups.at(-1)).toMatchObject({ id: 'more', label: 'More' });
      expect(groups.at(-1)!.items.map((m) => m.id)).toEqual(['brand-new']);
    }
  });
});

describe('services follow their group (code check M2)', () => {
  it('turns a service off only while Grouped menu is on and its group is off', async () => {
    const { withGroups } = await import('@/core/services/config');
    const live = { turnstile: { on: true, siteKey: '1x00000000000000000000AA' }, posthog: { on: true, token: 'phc_x', region: 'us' as const }, realtime: { on: true }, webAnalytics: { on: true, token: 'abc' } };
    adminStore.setModule(groupSwitchId('outreach'), false);
    expect(withGroups(live)).toEqual(live); // Grouped menu off: nothing changes
    adminStore.setModule('grouped_menu', true);
    const out = withGroups(live);
    expect(out.posthog.on).toBe(false);
    expect(out.webAnalytics.on).toBe(false);
    expect(out.turnstile.on).toBe(true);
    expect(out.realtime.on).toBe(true);
    adminStore.setModule(groupSwitchId('signin'), false);
    adminStore.setModule(groupSwitchId('rooms_events'), false);
    expect(withGroups(live)).toMatchObject({ turnstile: { on: false, siteKey: null }, realtime: { on: false } });
  });
});
