import type { RoleColorGroup, RoleColorRule, RoleColorSettings } from './types';

/**
 * Joey's ten event colors (Nov 20 spec), with shades picked to pull the risky pairs apart in low light:
 * a royal blue against a red-violet purple, an aqua teal against the green. Codes and patterns ride with every color.
 */
export const DEFAULT_GROUPS: RoleColorGroup[] = [
  { id: 'directors', color: '#2F6BFF', code: 'DIR', pattern: 'solid' },
  { id: 'producers', color: '#16A34A', code: 'PRO', pattern: 'dots' },
  { id: 'actors', color: '#FFE14D', code: 'ACT', pattern: 'stars' },
  { id: 'camera', color: '#D92D27', code: 'CAM', pattern: 'bars' },
  { id: 'writers', color: '#A43FE0', code: 'WRI', pattern: 'stripes' },
  { id: 'post', color: '#FF7A1A', code: 'PST', pattern: 'checks' },
  { id: 'hmw', color: '#FF4FA3', code: 'HMW', pattern: 'waves' },
  { id: 'sound', color: '#F4F4F4', code: 'SND', pattern: 'sound' },
  { id: 'art', color: '#14B8A6', code: 'ART', pattern: 'triangles' },
  { id: 'lighting', color: '#A3E635', code: 'LG', pattern: 'zigzag' },
];

/** Departments map one to one; Actors by category; the four roles with no department by hand. */
export const DEFAULT_RULES: RoleColorRule[] = [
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

export const DEFAULT_SETTINGS: RoleColorSettings = { groups: DEFAULT_GROUPS, rules: DEFAULT_RULES };

/** The outline for a member with no primary role, and for AI accounts: neutral, never the brand gold. */
export const NO_ROLE_COLOR = '#8A8A8A';
