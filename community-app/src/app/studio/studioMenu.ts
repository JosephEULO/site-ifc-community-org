import type { FeatureModule } from '@/core/modules/registry';

/**
 * The Studio side menu, one order on every page (Joey's mockups, 2026-11-15). Labels follow the mockups.
 * Pages switched off, or not for this person, simply don't show. A page not listed here still shows, at the end
 * of the second group, so switching a new module on never hides it. Search lives in the top bar instead.
 */
export const STUDIO_MENU: { id: string; moduleIds: string[] }[] = [
  { id: 'main', moduleIds: ['feed', 'lounge', 'discover', 'members', 'spaces', 'projects', 'events', 'rough-cuts', 'lab'] },
  { id: 'work', moduleIds: ['challenges', 'casting', 'jobs', 'screening', 'talent', 'resources', 'fiscal'] },
  { id: 'you', moduleIds: ['messages', 'notifications', 'saved', 'help'] },
  { id: 'staff', moduleIds: ['moderation', 'support', 'admin'] },
];

export const STUDIO_LABELS: Record<string, string> = {
  lounge: 'The Lounge', casting: 'Casting Calls', jobs: 'Job Board', screening: 'Screening Room',
  help: 'Help & Support', support: 'Support Inbox',
};

/** Not a module of its own, but in the Studio menu. */
export const NOTIFICATIONS_ITEM: FeatureModule = {
  id: 'notifications', label: 'Notifications', path: '/notifications', icon: 'help', enabled: true, status: 'live-demo',
};

const TOP_BAR_ONLY = ['search'];

export function studioMenuGroups(modules: FeatureModule[], signedIn: boolean): { id: string; items: FeatureModule[] }[] {
  const all = signedIn ? [...modules, NOTIFICATIONS_ITEM] : modules;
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
