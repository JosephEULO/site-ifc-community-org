import { getRole, rankedRoles, roleSearchTerms } from '@/core/taxonomy';
import type { Member } from '@/core/types';

/**
 * The Members page filters the directory it already holds instead of asking the server again for every tab and every
 * letter typed (Joey, 2026-11-28: "There is a noticeable delay when searching for members"). Each ask used to fetch the
 * whole directory again and show a blank box until it came back. Up to this many members the page filters in the
 * browser; a bigger directory goes back to asking the server, a moment after typing stops.
 */
export const LOCAL_DIRECTORY_MAX = 2000;

export interface DirectoryFilters {
  query?: string | null;
  roleId?: string | null;
  departmentId?: string | null;
  skill?: string | null;
  /** A people group (Actors, Above-the-Line, Below-the-Line) or one of its parts: any of these roles. */
  roleIds?: readonly string[] | null;
}

/**
 * The words a search box match looks at, the same as the directory search on the server: name, handle, the location
 * as this viewer sees it (empty when the member hides it), skills (only on a full card), and every role's name, its
 * other names, its category, the title the member shows (e.g. "Actress") and the role's titles. The names in the
 * language on screen count too, as in the preview's search.
 */
function searchTerms(m: Member): string[] {
  const titles = m.roles.flatMap((s) => [s.displayLabel ?? '', ...(getRole(s.roleId)?.displayLabels ?? [])]);
  return [m.displayName, m.handle, m.location ?? '', ...(m.skills ?? []), ...roleSearchTerms(m.roles), ...titles];
}

export function memberMatchesQuery(m: Member, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return searchTerms(m).some((t) => t.toLowerCase().includes(q));
}

/** The directory filters of getMembers, applied to members already loaded. */
export function filterDirectory(members: readonly Member[], f: DirectoryFilters): Member[] {
  const skill = f.skill?.trim().toLowerCase() ?? '';
  const wanted = f.roleIds?.length ? new Set(f.roleIds) : null;
  return members.filter((m) => {
    const roles = rankedRoles(m.roles);
    if (f.roleId && !roles.some((r) => r.id === f.roleId)) return false;
    if (f.departmentId && !roles.some((r) => r.department === f.departmentId)) return false;
    if (wanted && !m.roles.some((r) => wanted.has(r.roleId))) return false;
    if (skill && !(m.skills ?? []).some((s) => s.toLowerCase().includes(skill))) return false;
    return memberMatchesQuery(m, f.query ?? '');
  });
}
