import { getRole } from '../taxonomy';
import type { RoleSelection } from '../types';
import type { RoleColorGroup, RoleColorSettings } from './types';

/** The member's primary role: rank 1, or the lowest rank they hold. */
export function primaryRoleId(roles: readonly RoleSelection[] | undefined): string | null {
  if (!roles?.length) return null;
  return [...roles].sort((a, b) => a.rank - b.rank)[0]!.roleId;
}

/** Roles in rank order (primary, secondary, third). */
export function rankedRoleIds(roles: readonly RoleSelection[] | undefined): string[] {
  return [...(roles ?? [])].sort((a, b) => a.rank - b.rank).map((r) => r.roleId);
}

/** The group a role belongs to: a rule for the role itself wins, then its department, then its category. */
export function groupForRole(roleId: string | null | undefined, settings: RoleColorSettings): RoleColorGroup | null {
  if (!roleId) return null;
  const role = getRole(roleId);
  const live = (id: string | undefined) => settings.groups.find((g) => g.id === id && !g.retired) ?? null;
  const byRole = settings.rules.find((r) => r.kind === 'role' && r.value === roleId);
  if (byRole) return live(byRole.groupId);
  if (!role) return null;
  const byDept = role.department ? settings.rules.find((r) => r.kind === 'department' && r.value === role.department) : undefined;
  if (byDept) return live(byDept.groupId);
  const byCat = settings.rules.find((r) => r.kind === 'category' && r.value === role.categoryId);
  return byCat ? live(byCat.groupId) : null;
}

/** Where a role's color comes from, for Admin: its own rule, its department, its category, or nothing yet. */
export function ruleSource(roleId: string, settings: RoleColorSettings): 'role' | 'department' | 'category' | 'none' {
  const role = getRole(roleId);
  if (settings.rules.some((r) => r.kind === 'role' && r.value === roleId)) return 'role';
  if (role?.department && settings.rules.some((r) => r.kind === 'department' && r.value === role.department)) return 'department';
  if (role && settings.rules.some((r) => r.kind === 'category' && r.value === role.categoryId)) return 'category';
  return 'none';
}
