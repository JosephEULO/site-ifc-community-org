import type { FeatureModule } from '@/core/modules/registry';
import { groupPath, MEMBER_GROUPS } from '@/core/taxonomy/groups';
import { DESKTOP_MENU_GROUPS, PHONE_MENU_GROUPS } from '@/core/modules/groups';

/**
 * The Studio side menu, one order on every page (Joey's mockups, 2026-11-15). Labels follow the mockups.
 * Pages switched off, or not for this person, simply don't show. A page not listed here still shows, at the end
 * of the second group, so switching a new module on never hides it. Search lives in the top bar instead.
 */
export const STUDIO_MENU: { id: string; moduleIds: string[] }[] = [
  // Joey's Discover mockup (2026-11-16): Connections sits under Members.
  { id: 'main', moduleIds: ['feed', 'lounge', 'discover', 'near-me', 'members', 'crews', 'connections'] },
  { id: 'browse', moduleIds: ['actors', 'above-the-line', 'below-the-line', 'spaces', 'projects', 'events', 'chapters', 'rough-cuts', 'lab'] },
  { id: 'work', moduleIds: ['challenges', 'casting', 'jobs', 'screening', 'resources', 'talent', 'fiscal'] },
  { id: 'you', moduleIds: ['saved', 'perks', 'help', 'report-bug', 'ideas'] },
  { id: 'staff', moduleIds: ['moderation', 'support', 'feedback', 'admin'] },
];

export const STUDIO_LABELS: Record<string, string> = {
  lounge: 'The Lounge', casting: 'Casting Calls', jobs: 'Job Board', screening: 'Screening Room',
  help: 'Help & Support', 'report-bug': 'Report a Bug', ideas: 'Suggest a Feature', feedback: 'Feedback', support: 'Support Inbox',
};

/** Not a module of its own, but in the Studio menu. */
export const NOTIFICATIONS_ITEM: FeatureModule = {
  id: 'notifications', label: 'Notifications', path: '/notifications', icon: 'help', enabled: true, status: 'live-demo',
};

/**
 * Actors, Above-the-Line and Below-the-Line (Joey's Discover mockup, 2026-11-16): not modules of their own but the
 * member directory filtered to a people group, so they show whenever the directory does.
 */
const GROUP_ICONS = { actors: 'masks', 'above-the-line': 'chair', 'below-the-line': 'gear' } as const;
export const GROUP_ITEMS: FeatureModule[] = MEMBER_GROUPS.map((g) => ({
  id: g.id, label: g.label, path: groupPath(g.id), icon: GROUP_ICONS[g.id], enabled: true, status: 'live-demo',
}));

/** The menu item to mark for the page: a people group's item on the directory filtered to that group. */
export function studioActiveId(activeId: string | undefined, pathname: string, search: string): string | undefined {
  if (activeId !== 'members' || pathname !== '/members') return activeId;
  const group = new URLSearchParams(search).get('group');
  return GROUP_ITEMS.some((g) => g.id === group) ? group! : activeId;
}

/**
 * In the top bar instead of the side menu: Search, Messages and Notifications (Joey, 2026-12-03: remove Messages and
 * Notifications from the side menu). The top bar's search, bell and messages icons show on every screen size, so phones
 * still reach all three. Admin stays in the side menu unless admin_in_profile_menu moves it.
 */
export const TOP_BAR_ONLY = ['search', 'messages', 'notifications'];

export function studioMenuGroups(modules: FeatureModule[], signedIn: boolean): { id: string; items: FeatureModule[] }[] {
  const withGroups = modules.some((m) => m.id === 'members') ? [...modules, ...GROUP_ITEMS] : modules;
  const all = signedIn ? [...withGroups, NOTIFICATIONS_ITEM] : withGroups;
  const listed = new Set(STUDIO_MENU.flatMap((g) => g.moduleIds).concat(TOP_BAR_ONLY));
  const extra = all.filter((m) => !listed.has(m.id));
  return STUDIO_MENU.map((g) => ({
    id: g.id,
    items: [
      ...g.moduleIds.map((id) => all.find((m) => m.id === id)).filter((m): m is FeatureModule => Boolean(m)),
      ...(g.id === 'work' ? extra : []),
    ],
  })).filter((g) => g.items.length > 0);
}

export type StudioMenuVariant = 'desktop' | 'phone';

/** A heading's group: label null for the top of the menu, which has no heading. */
export interface StudioHeadedGroup { id: string; label: string | null; items: FeatureModule[] }

/**
 * The grouped menu (grouped_menu switch, core/modules/groups.ts): the same entries as studioMenuGroups, under headings.
 * Computers get option B (the sidebar), phones option A (the tab bar's More sheet, which lists what isn't a tab). An entry
 * not in any group shows under "More" at the end, so switching a new module on never hides it.
 */
export function groupedStudioMenu(modules: FeatureModule[], signedIn: boolean, variant: StudioMenuVariant): StudioHeadedGroup[] {
  const withGroups = modules.some((m) => m.id === 'members') ? [...modules, ...GROUP_ITEMS] : modules;
  const all = signedIn ? [...withGroups, NOTIFICATIONS_ITEM] : withGroups;
  const defs = variant === 'phone' ? PHONE_MENU_GROUPS : DESKTOP_MENU_GROUPS;
  const listed = new Set(defs.flatMap((g) => g.menuIds).concat(TOP_BAR_ONLY));
  const groups: StudioHeadedGroup[] = defs.map((g) => ({
    id: g.id,
    label: g.label,
    items: g.menuIds.map((id) => all.find((m) => m.id === id)).filter((m): m is FeatureModule => Boolean(m)),
  }));
  const extra = all.filter((m) => !listed.has(m.id));
  if (extra.length) groups.push({ id: 'more', label: 'More', items: extra });
  return groups.filter((g) => g.items.length > 0);
}

/**
 * The phone's More sheet (MOBILE-TABBAR-001, Tony Dec 29: "the mobile menu needs to be updated with the menu options
 * that's in the regular desktop site"). The same menu as the computer's, built from the full list, minus what is already
 * a tab. Built from what was left after the tabs, it lost Actors, Above-the-Line and Below-the-Line, which only appear
 * while Members is in the list, and Members is a tab.
 */
export function withoutTabs<G extends { items: FeatureModule[] }>(groups: G[], tabIds: readonly string[]): G[] {
  if (!tabIds.length) return groups;
  const tabs = new Set(tabIds);
  return groups.map((g) => ({ ...g, items: g.items.filter((m) => !tabs.has(m.id)) })).filter((g) => g.items.length > 0);
}
