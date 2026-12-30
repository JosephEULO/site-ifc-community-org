import type { FeatureModule } from '@/core/modules/registry';

/**
 * The calm side menu: the same pages as before, sorted into a few short groups instead of one long list.
 * The first group has no heading and is always open; the others open and close. A page not listed here
 * still shows, in "More", so switching a new module on never hides it.
 */
export interface NavGroupDef { id: string; label: string | null; moduleIds: string[] }

export const NAV_GROUPS: NavGroupDef[] = [
  { id: 'main', label: null, moduleIds: ['feed', 'discover', 'near-me', 'messages', 'saved'] },
  { id: 'community', label: 'Community', moduleIds: ['spaces', 'lounge', 'members', 'crews', 'connections', 'talent', 'events', 'chapters', 'perks'] },
  { id: 'create', label: 'Make and gigs', moduleIds: ['projects', 'challenges', 'casting', 'jobs', 'screening', 'rough-cuts', 'fiscal'] },
  { id: 'learn', label: 'Level-Up', moduleIds: ['lab', 'resources', 'help', 'report-bug', 'ideas'] },
  { id: 'staff', label: 'Staff', moduleIds: ['moderation', 'support', 'feedback', 'admin'] },
];

/** Already in the header, so the calm menu leaves it out. */
export const HEADER_MODULE_IDS = ['search'];

export interface NavGroup { id: string; label: string | null; modules: FeatureModule[] }

/** Sorts the visible modules into groups, keeping the registry's order inside each group and dropping empty groups. */
export function groupModules(modules: FeatureModule[]): NavGroup[] {
  const known = new Set(NAV_GROUPS.flatMap((g) => g.moduleIds).concat(HEADER_MODULE_IDS));
  const groups: NavGroup[] = NAV_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    modules: g.moduleIds.map((id) => modules.find((m) => m.id === id)).filter((m): m is FeatureModule => Boolean(m)),
  }));
  const rest = modules.filter((m) => !known.has(m.id));
  if (rest.length) groups.push({ id: 'more', label: 'More', modules: rest });
  return groups.filter((g) => g.modules.length > 0);
}
