import type { FeatureModule } from '@/core/modules/registry';
import { groupPath, MEMBER_GROUPS } from '@/core/taxonomy/groups';

/**
 * The Studio side menu, one order on every page (Joey's mockups, 2026-11-15). Labels follow the mockups.
 * Pages switched off, or not for this person, simply don't show. A page not listed here still shows, at the end
 * of the second group, so switching a new module on never hides it. Search lives in the top bar instead.
 */
export const STUDIO_MENU: { id: string; moduleIds: string[] }[] = [
  // Joey's Discover mockup (2026-11-16): Connections sits under Members.
  { id: 'main', moduleIds: ['feed', 'lounge', 'discover', 'members', 'connections'] },
  { id: 'browse', moduleIds: ['actors', 'above-the-line', 'below-the-line', 'spaces', 'projects', 'events', 'rough-cuts', 'lab'] },
  { id: 'work', moduleIds: ['challenges', 'casting', 'jobs', 'screening', 'resources', 'talent', 'fiscal'] },
  { id: 'you', moduleIds: ['messages', 'notifications', 'saved', 'perks', 'help', 'report-bug'] },
  { id: 'staff', moduleIds: ['moderation', 'support', 'admin'] },
];

export const STUDIO_LABELS: Record<string, string> = {
  lounge: 'The Lounge', casting: 'Casting Calls', jobs: 'Job Board', screening: 'Screening Room',
  help: 'Help & Support', 'report-bug': 'Report a Bug', support: 'Support Inbox',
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

/** In the top bar instead of the side menu: Search, and Admin in the account menu (Joey, Nov 27). */
export const TOP_BAR_ONLY = ['search', 'admin'];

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
