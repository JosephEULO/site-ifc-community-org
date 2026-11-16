import { z } from 'zod';
import { categories as configCategories, departments as configDepartments, roles as configRoles, portfolioSections, MAX_ROLES, type Department, type FieldDef, type FieldType, type PortfolioSectionDef, type ProfessionalRole, type ProfileCategory, type SectionLayout } from './config';
import type { RoleSelection } from '../types';
import { t } from '@/core/i18n';
import { categoryText, roleText, showAsText } from './text';

export { portfolioSections, MAX_ROLES };
export * from './text';
export type { Department, FieldDef, FieldType, PortfolioSectionDef, ProfessionalRole, ProfileCategory, SectionLayout };

/**
 * The live role list: the configured roles plus any the super-admin added, with retired roles
 * marked inactive. It is updated in place by applyRoleOverrides(), so screens that read
 * `roles` always see the current list. Retired roles stay here so existing profiles still show them.
 */
export const roles: ProfessionalRole[] = configRoles.map((r) => ({ ...r }));
/** Live departments and categories: the configured ones with any names the super-admin changed. */
export const departments: Department[] = configDepartments.map((d) => ({ ...d }));
export const categories: ProfileCategory[] = configCategories.map((c) => ({ ...c }));

let roleById = new Map(roles.map((role) => [role.id, role]));
const categoryById = new Map(categories.map((c) => [c.id, c]));

/** A super-admin's change to a role (Joey, 2026-11-12). The role keeps its id, so members who hold it keep it. */
export interface RoleEdit {
  label?: string;
  categoryId?: string;
  /** A department id, or null to take the role out of every department. */
  department?: string | null;
}

export interface RoleOverrides {
  /** Roles added by the super-admin. */
  custom: ProfessionalRole[];
  /** Ids of roles retired by the super-admin (configured or custom). */
  retired: string[];
  /** Renamed or moved roles, by role id. */
  edits?: Record<string, RoleEdit>;
  /** Renamed departments and categories, by id. */
  departmentLabels?: Record<string, string>;
  categoryLabels?: Record<string, string>;
}

function applyEdit(role: ProfessionalRole, edit: RoleEdit | undefined): ProfessionalRole {
  if (!edit) return role;
  const next = { ...role };
  if (edit.label && edit.label !== role.label) {
    next.label = edit.label;
    // The old name stays searchable, and a "Show as" title that was the old name follows the rename.
    const old = role.label.toLowerCase();
    if (!next.aliases.includes(old)) next.aliases = [...next.aliases, old];
    if (next.displayLabels) next.displayLabels = next.displayLabels.map((l) => (l === role.label ? edit.label! : l));
  }
  if (edit.categoryId) next.categoryId = edit.categoryId;
  if (edit.department === null) delete next.department;
  else if (edit.department) next.department = edit.department;
  return next;
}

export function applyRoleOverrides(overrides: RoleOverrides) {
  const next = [...configRoles.map((r) => ({ ...r })), ...overrides.custom.map((r) => ({ ...r }))]
    .map((r) => ({ ...applyEdit(r, overrides.edits?.[r.id]), active: !overrides.retired.includes(r.id) }));
  roles.splice(0, roles.length, ...next);
  roleById = new Map(roles.map((role) => [role.id, role]));
  // Names change in place so every screen holding these objects sees them.
  for (const d of departments) d.label = overrides.departmentLabels?.[d.id] ?? configDepartments.find((c) => c.id === d.id)!.label;
  for (const c of categories) c.label = overrides.categoryLabels?.[c.id] ?? configCategories.find((x) => x.id === c.id)!.label;
}

export function isConfiguredRole(id: string): boolean {
  return configRoles.some((r) => r.id === id);
}

export function getRole(id: string): ProfessionalRole | undefined {
  return roleById.get(id);
}

export function getCategory(id: string): ProfileCategory | undefined {
  return categoryById.get(id);
}

/** The title a profile shows for one of its roles: the member's chosen display title, if the role offers it. */
export function roleLabelFor(selection: RoleSelection): string {
  const role = roleById.get(selection.roleId);
  if (!role) return selection.roleId;
  return selection.displayLabel && role.displayLabels?.includes(selection.displayLabel) ? selection.displayLabel : role.label;
}

/** The title a profile shows for one of its roles, in the language on screen (built-in titles translated). */
export function roleTitleText(selection: RoleSelection): string {
  return showAsText(selection.roleId, roleLabelFor(selection));
}

/** Roles ordered by rank with the title each shows on this profile. */
export function rankedRoleLabels(selection: RoleSelection[]): { role: ProfessionalRole; label: string; rank: RoleSelection['rank'] }[] {
  return [...selection]
    .sort((a, b) => a.rank - b.rank)
    .map((s) => ({ s, role: roleById.get(s.roleId) }))
    .filter((x): x is { s: RoleSelection; role: ProfessionalRole } => Boolean(x.role))
    .map(({ s, role }) => ({ role, label: roleLabelFor(s), rank: s.rank }));
}

/** Roles ordered by rank: primary first. */
export function rankedRoles(selection: RoleSelection[]): ProfessionalRole[] {
  return [...selection]
    .sort((a, b) => a.rank - b.rank)
    .map((s) => roleById.get(s.roleId))
    .filter((role): role is ProfessionalRole => Boolean(role));
}

/** A profile's category follows its primary role (approved decision 5). */
export function profileCategory(selection: RoleSelection[]): ProfileCategory | undefined {
  const primary = rankedRoles(selection)[0];
  return primary ? categoryById.get(primary.categoryId) : undefined;
}

/**
 * The single source of truth for role rules. The same schema runs in forms and in the
 * mock API's write path (and later the server), so the rules are not UI-only.
 * - 1 to 3 roles; exactly one primary
 * - ranks 1, 2, 3 each used at most once and filled in order
 * - no duplicate roles; every role must exist and be active
 */
export function roleSelectionSchemaFor(keepRoleIds: readonly string[] = []) {
  // Messages are worked out when they are shown, so they come in the language on screen.
  return z
    .array(z.object({ roleId: z.string().min(1), rank: z.union([z.literal(1), z.literal(2), z.literal(3)]), displayLabel: z.string().optional() }))
    .min(1, { error: () => t('taxonomy:errors.choosePrimary') })
    .max(MAX_ROLES, { error: () => t('taxonomy:errors.atMost', { max: MAX_ROLES }) })
    .superRefine((selection, ctx) => {
      const ranks = selection.map((s) => s.rank).sort();
      ranks.forEach((rank, i) => {
        if (rank !== i + 1) {
          ctx.addIssue({ code: 'custom', message: t('taxonomy:errors.inOrder') });
        }
      });
      const ids = selection.map((s) => s.roleId);
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: 'custom', message: t('taxonomy:errors.once') });
      }
      for (const { roleId, displayLabel } of selection) {
        const role = roleById.get(roleId);
        if (role && displayLabel !== undefined && !(role.displayLabels ?? [role.label]).includes(displayLabel)) {
          ctx.addIssue({ code: 'custom', message: t('taxonomy:errors.cantShowAs', { role: roleText(role), label: displayLabel }) });
        }
      }
      for (const id of ids) {
        const role = roleById.get(id);
        if (!role) {
          ctx.addIssue({ code: 'custom', message: t('taxonomy:errors.unknown', { id }) });
        } else if (!role.active && !keepRoleIds.includes(id)) {
          // A retired role can't be newly chosen, but members who already hold it keep it.
          ctx.addIssue({ code: 'custom', message: t('taxonomy:errors.retired', { role: roleText(role) }) });
        }
      }
    });
}

/** Rules for choosing roles from scratch (a new profile). */
export const roleSelectionSchema = roleSelectionSchemaFor();

/** Text a member can be found by: every selected role plus its aliases and category. */
export function roleSearchTerms(selection: RoleSelection[]): string[] {
  // The names in the language on screen count too, so "directora" finds a Director.
  return rankedRoles(selection).flatMap((role) => {
    const category = categoryById.get(role.categoryId);
    const names = [role.label, ...role.aliases, category?.label ?? ''];
    const shown = [roleText(role), category ? categoryText(category) : ''].filter((n) => n && !names.includes(n));
    return [...names, ...shown];
  });
}

/**
 * Portfolio sections a profile shows: the union of its roles' sections, primary role's first,
 * duplicates merged. Adding a role or section in config needs no screen changes.
 */
export function portfolioSectionsFor(selection: RoleSelection[]): PortfolioSectionDef[] {
  const ids = [...new Set(rankedRoles(selection).flatMap((role) => role.portfolioSections))];
  return ids
    .map((id) => portfolioSections.find((s) => s.id === id))
    .filter((s): s is PortfolioSectionDef => Boolean(s));
}
