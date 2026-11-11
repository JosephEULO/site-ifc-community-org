/**
 * Pure helpers for the three role slots. Every result is renumbered 1, 2, 3 in order,
 * so the UI can never produce a gap, a duplicate or a fourth role.
 */
import { MAX_ROLES } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';

type Rank = RoleSelection['rank'];

function normalize(ids: string[]): RoleSelection[] {
  return ids.slice(0, MAX_ROLES).map((roleId, i) => ({ roleId, rank: (i + 1) as Rank }));
}

export function orderedIds(selection: RoleSelection[]): string[] {
  return [...selection].sort((a, b) => a.rank - b.rank).map((s) => s.roleId);
}

/** Put a role in a slot (replacing what is there), or in the next empty slot. Ignores duplicates and a fourth role. */
export function placeRole(selection: RoleSelection[], roleId: string, slotIndex?: number): RoleSelection[] {
  const ids = orderedIds(selection);
  if (ids.includes(roleId)) return selection;
  if (slotIndex !== undefined && slotIndex < ids.length) {
    ids[slotIndex] = roleId;
    return normalize(ids);
  }
  if (ids.length >= MAX_ROLES) return selection;
  return normalize([...ids, roleId]);
}

export function removeAt(selection: RoleSelection[], slotIndex: number): RoleSelection[] {
  const ids = orderedIds(selection);
  ids.splice(slotIndex, 1);
  return normalize(ids);
}

export function moveSlot(selection: RoleSelection[], slotIndex: number, direction: -1 | 1): RoleSelection[] {
  const ids = orderedIds(selection);
  const target = slotIndex + direction;
  if (target < 0 || target >= ids.length) return selection;
  [ids[slotIndex], ids[target]] = [ids[target]!, ids[slotIndex]!];
  return normalize(ids);
}
