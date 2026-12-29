/** MOBILE-TABBAR-001: the phone menu (tab bar plus More) has every entry the computer's side menu has. */
import { describe, expect, it } from 'vitest';
import { featureModules, mobileTabs } from '@/core/modules/registry';
import { groupedStudioMenu, studioMenuGroups, withoutTabs } from './studioMenu';

const ids = (groups: { items: { id: string }[] }[]) => groups.flatMap((g) => g.items.map((m) => m.id));
// The tab bar's pages, chosen as AppShell chooses them.
const tabIds = mobileTabs(featureModules).tabs.map((m) => m.id);

describe('phone menu', () => {
  it('the tabs are Home, Lounge, Discover (then Me)', () => {
    expect(tabIds).toEqual(['feed', 'lounge', 'discover']);
  });
  it('a tab switched off makes room for the next page in the menu', () => {
    const rest = featureModules.filter((m) => m.id !== 'discover');
    const next = rest.find((m) => !m.mobileTab)!.id;
    expect(mobileTabs(rest).tabs.map((m) => m.id)).toEqual(['feed', 'lounge', next]);
  });
  for (const signedIn of [true, false]) {
    it(`plain menu, ${signedIn ? 'signed in' : 'signed out'}: tabs plus More hold the computer's menu, once each`, () => {
      const desktop = ids(studioMenuGroups(featureModules, signedIn));
      const phone = [...tabIds, ...ids(withoutTabs(studioMenuGroups(featureModules, signedIn), tabIds))];
      expect([...phone].sort()).toEqual([...desktop].sort());
      expect(desktop).toEqual(expect.arrayContaining(['actors', 'above-the-line', 'below-the-line']));
    });
    it(`grouped menu, ${signedIn ? 'signed in' : 'signed out'}: tabs plus More hold the computer's menu, once each`, () => {
      const desktop = ids(groupedStudioMenu(featureModules, signedIn, 'desktop'));
      const phone = [...tabIds, ...ids(withoutTabs(groupedStudioMenu(featureModules, signedIn, 'phone'), tabIds))];
      expect([...phone].sort()).toEqual([...desktop].sort());
    });
  }
  it('drops a group the tabs empty out', () => {
    const [a, b, c] = featureModules as [typeof featureModules[number], typeof featureModules[number], typeof featureModules[number]];
    const groups = [{ id: 'a', items: [a] }, { id: 'b', items: [b, c] }];
    expect(withoutTabs(groups, [a.id]).map((g) => g.id)).toEqual(['b']);
  });
});
