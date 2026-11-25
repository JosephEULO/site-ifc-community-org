import { getRole, roleText } from '@/core/taxonomy';
import { groupForRole, isLight, NO_ROLE_COLOR, primaryRoleId, useRoleColorSettings, useRoleColorsOn, groupLabel } from '@/core/roleColors';
import type { RoleSelection } from '@/core/types';
import { t } from '@/core/i18n';

type Size = 'sm' | 'md' | 'row' | 'feature' | 'lg' | 'xl';
/** Thinner on small pictures so the face stays the focus (plan: 1.5 px small, 2 px medium, 3 px large). */
const WIDTH: Record<Size, number> = { sm: 1.5, md: 2, row: 2, feature: 2, lg: 3, xl: 3 };

export interface RoleRing { color: string; shadow: string; title: string }

/**
 * The avatar outline in the member's primary role color, while Role Colors is on (Joey, Nov 20: "the outline of the
 * member's profile avatar should be the color based on their primary role"). No primary role, or an AI account: gray.
 * Pictures that weren't given the member's roles (a Space, an event, a partial record) get no outline.
 */
export function useRoleRing(member: { roles?: readonly RoleSelection[]; isAi?: boolean } | null, size: Size): RoleRing | null {
  const on = useRoleColorsOn();
  const settings = useRoleColorSettings();
  if (!on || !member || (!member.roles && !member.isAi)) return null;
  const roleId = member.isAi ? null : primaryRoleId(member.roles);
  const group = groupForRole(roleId, settings);
  const color = group?.color ?? NO_ROLE_COLOR;
  const w = WIDTH[size];
  // Light colors get a fine dark line outside the ring so white and yellow still show on light pages.
  const shadow = `0 0 0 ${w}px ${color}${isLight(color) ? `, 0 0 0 ${w + 1}px rgba(0,0,0,0.45)` : ''}`;
  const role = roleId ? getRole(roleId) : undefined;
  const title = role ? (group ? `${roleText(role)} · ${groupLabel(group)}` : roleText(role)) : t('networking:Ring.noRole');
  return { color, shadow, title };
}
