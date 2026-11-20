/** Role colors (Event Networking plan, Joey 2026-11-20): a color, code and pattern for each group of roles. */
export type PatternId = 'solid' | 'dots' | 'stars' | 'bars' | 'stripes' | 'checks' | 'waves' | 'sound' | 'triangles' | 'zigzag';

export interface RoleColorGroup {
  id: string;
  /** #rrggbb. */
  color: string;
  /** Two to four letters shown on passes beside the role name, so color is never the only cue. */
  code: string;
  pattern: PatternId;
  /** The group's name when the Super Admin changed it; unset shows the translated default. */
  label?: string;
  /** The glow-necklace color's name when changed; unset shows the translated default. */
  glow?: string;
  /** Added by the Super Admin (not one of the ten starting groups). */
  custom?: boolean;
  /** Retired groups keep their place in old settings but no role points at them. */
  retired?: boolean;
}

/** Which group a role belongs to: matched by the role itself first, then its department, then its category. */
export interface RoleColorRule {
  kind: 'role' | 'department' | 'category';
  value: string;
  groupId: string;
}

export interface RoleColorSettings {
  groups: RoleColorGroup[];
  rules: RoleColorRule[];
}
