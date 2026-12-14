// The avatar outline colour on the data service: the member's primary role's colour group, as the app's useRoleRing
// (src/design-system/roleRing.ts) works it out with src/core/roleColors (groupForRole). A rule for the role itself wins,
// then its department, then its category; no primary role, an AI account, or a role in no group: gray.
// The groups and rules below are a copy of src/core/roleColors/defaults.ts (src/core/roleColors/serverCopy.test.ts keeps
// them the same). Role colours have no saved settings on the live site yet (store.ts: saving for everyone comes later),
// so the defaults are what every member sees.

export const RING_GROUPS = [
  { id: 'directors', color: '#2F6BFF' },
  { id: 'producers', color: '#16A34A' },
  { id: 'actors', color: '#FFE14D' },
  { id: 'camera', color: '#D92D27' },
  { id: 'writers', color: '#A43FE0' },
  { id: 'post', color: '#FF7A1A' },
  { id: 'hmw', color: '#FF4FA3' },
  { id: 'sound', color: '#F4F4F4' },
  { id: 'art', color: '#14B8A6' },
  { id: 'lighting', color: '#A3E635' },
];
export const RING_RULES = [
  { kind: 'department', value: 'directing', groupId: 'directors' },
  { kind: 'department', value: 'producing', groupId: 'producers' },
  { kind: 'department', value: 'writing', groupId: 'writers' },
  { kind: 'department', value: 'camera', groupId: 'camera' },
  { kind: 'department', value: 'lighting-grip', groupId: 'lighting' },
  { kind: 'department', value: 'sound', groupId: 'sound' },
  { kind: 'department', value: 'post', groupId: 'post' },
  { kind: 'department', value: 'art', groupId: 'art' },
  { kind: 'department', value: 'hair-makeup', groupId: 'hmw' },
  { kind: 'department', value: 'wardrobe', groupId: 'hmw' },
  { kind: 'category', value: 'actor', groupId: 'actors' },
  { kind: 'role', value: 'photographer', groupId: 'camera' },
  { kind: 'role', value: 'musician', groupId: 'sound' },
  { kind: 'role', value: 'illustrator', groupId: 'art' },
  { kind: 'role', value: 'animator', groupId: 'post' },
];
export const NO_ROLE_RING = '#8A8A8A';

/** The colour for a role (its id, department and category), or gray. Same order as groupForRole. */
export function ringForRole(role) {
  if (!role) return NO_ROLE_RING;
  const color = (rule) => (rule ? RING_GROUPS.find((g) => g.id === rule.groupId)?.color ?? NO_ROLE_RING : null);
  return color(RING_RULES.find((r) => r.kind === 'role' && r.value === role.id))
    ?? (role.department_id ? color(RING_RULES.find((r) => r.kind === 'department' && r.value === role.department_id)) : null)
    ?? color(RING_RULES.find((r) => r.kind === 'category' && r.value === role.category_id))
    ?? NO_ROLE_RING;
}

/** The outline colour (#rrggbb) for a primary role id (null: no primary role, or an AI account): gray when none. */
export async function ringColorOf(env, roleId) {
  if (!roleId) return NO_ROLE_RING;
  const role = await env.DB.prepare('select id, department_id, category_id from roles where id = ?1').bind(roleId).first();
  return ringForRole(role ?? { id: roleId, department_id: null, category_id: null });
}
