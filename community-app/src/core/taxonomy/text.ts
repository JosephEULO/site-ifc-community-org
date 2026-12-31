/**
 * The built-in role, category, department, group and portfolio names in the language on screen (Languages module).
 * Names are data the Super Admin can edit on the live site, so a name shows translated only while it is still the
 * built-in English one; a renamed or added role keeps the name the Super Admin typed. Members' own "Show as" titles
 * stay as chosen unless they are one of the built-in titles (Actor / Actress).
 */
import { t } from '@/core/i18n';
import { categories as configCategories, categoriesV2 as configCategoriesV2, departments as configDepartments, portfolioSections as configSections, roles as configRoles, rolesV2 as configRolesV2, VIDEO_KIND_MAX, VIDEO_KINDS, type FieldDef } from './config';
import type { MemberGroup, MemberGroupPart } from './groups';

const builtInRole = (id: string) => configRoles.find((r) => r.id === id) ?? configRolesV2.find((r) => r.id === id);
const builtInCategory = (id: string) => configCategories.find((c) => c.id === id) ?? configCategoriesV2.find((c) => c.id === id);
const builtInDepartment = (id: string) => configDepartments.find((d) => d.id === id);
const builtInSection = (id: string) => configSections.find((s) => s.id === id);

/** A key-safe form of a built-in word ("Voice sample" → "voiceSample"). */
const keyOf = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : ''));

/** A role's name: translated while it is the built-in name, otherwise as the Super Admin typed it. */
export function roleText(role: { id: string; label: string }): string {
  const built = builtInRole(role.id);
  if (!built || built.label !== role.label) return role.label;
  return t(`taxonomy:roles.${role.id}`, { defaultValue: role.label });
}

/** A "Show as" title (Actor or Actress): translated when it is one of the role's built-in titles, otherwise as chosen. */
export function showAsText(roleId: string, label: string): string {
  const built = builtInRole(roleId);
  if (!built) return label;
  if (label === built.label) return t(`taxonomy:roles.${roleId}`, { defaultValue: label });
  if (built.displayLabels?.includes(label)) return t(`taxonomy:showAs.${roleId}.${keyOf(label)}`, { defaultValue: label });
  return label;
}

/** A profile category's name ("Actor", "Artist", "Filmmaker"). */
export function categoryText(cat: { id: string; label: string }): string {
  const built = builtInCategory(cat.id);
  if (!built || built.label !== cat.label) return cat.label;
  return t(`taxonomy:categories.${cat.id}.label`, { defaultValue: cat.label });
}

export function categoryDescriptionText(cat: { id: string; description: string }): string {
  const built = builtInCategory(cat.id);
  if (!built || built.description !== cat.description) return cat.description;
  return t(`taxonomy:categories.${cat.id}.description`, { defaultValue: cat.description });
}

/** A crew department's name. */
export function departmentText(dept: { id: string; label: string }): string {
  const built = builtInDepartment(dept.id);
  if (!built || built.label !== dept.label) return dept.label;
  return t(`taxonomy:departments.${dept.id}`, { defaultValue: dept.label });
}

/** A portfolio section's name and description. */
export function sectionText(section: { id: string; label: string }): string {
  const built = builtInSection(section.id);
  if (!built || built.label !== section.label) return section.label;
  return t(`taxonomy:sections.${section.id}.label`, { defaultValue: section.label });
}

export function sectionDescriptionText(section: { id: string; description: string }): string {
  const built = builtInSection(section.id);
  if (!built || built.description !== section.description) return section.description;
  return t(`taxonomy:sections.${section.id}.description`, { defaultValue: section.description });
}

/** A portfolio field's label ("Title", "Character or role", ...). */
export function fieldText(sectionId: string, field: Pick<FieldDef, 'key' | 'label'>): string {
  const built = builtInSection(sectionId)?.fields.find((f) => f.key === field.key);
  if (!built || built.label !== field.label) return field.label;
  return t(`taxonomy:sections.${sectionId}.fields.${field.key}`, { defaultValue: field.label });
}

/** A portfolio field's placeholder, translated where it is wording ("Project title", "12 pages"). */
export function fieldPlaceholderText(sectionId: string, field: Pick<FieldDef, 'key' | 'placeholder'>): string | undefined {
  if (!field.placeholder) return field.placeholder;
  const built = builtInSection(sectionId)?.fields.find((f) => f.key === field.key);
  if (!built || built.placeholder !== field.placeholder) return field.placeholder;
  return t(`taxonomy:sections.${sectionId}.placeholders.${field.key}`, { defaultValue: field.placeholder });
}

const BUILT_IN_OPTIONS = new Set(configSections.flatMap((s) => s.fields.flatMap((f) => f.options ?? [])));

/** A choice in a portfolio list ("Feature", "Voice sample"). Saved values stay English; this is only what shows. */
export function optionText(value: string): string {
  if (!BUILT_IN_OPTIONS.has(value)) return value;
  return t(`taxonomy:options.${keyOf(value)}`, { defaultValue: value });
}

/** A type of video from the menu, in the language on screen; anything else is the member's own words, as written. */
export function videoKindText(value: string): string {
  if (!VIDEO_KINDS.includes(value)) return value;
  return t(`taxonomy:videoKinds.${keyOf(value)}`, { defaultValue: value });
}

/** The type a member gave a video (switch video_types), or '' when they gave none: then its section's name says it. */
export function reelKindText(values: { kind?: string }): string {
  return videoKindText([...(values.kind ?? '').trim()].slice(0, VIDEO_KIND_MAX).join(''));
}

/** The people groups on Discover and Members (Actors, Above-the-Line, Below-the-Line). */
export function groupText(group: Pick<MemberGroup, 'id' | 'label'>): string {
  return t(`taxonomy:groups.${group.id}.label`, { defaultValue: group.label });
}

export function groupTaglineText(group: Pick<MemberGroup, 'id' | 'tagline'>): string {
  return t(`taxonomy:groups.${group.id}.tagline`, { defaultValue: group.tagline });
}

export function groupDescriptionText(group: Pick<MemberGroup, 'id' | 'description'>): string {
  return t(`taxonomy:groups.${group.id}.description`, { defaultValue: group.description });
}

export function groupPartText(groupId: string, part: Pick<MemberGroupPart, 'id' | 'label'>): string {
  return t(`taxonomy:groups.${groupId}.parts.${part.id}.label`, { defaultValue: part.label });
}

export function groupPartNoteText(groupId: string, part: Pick<MemberGroupPart, 'id' | 'note'>): string | undefined {
  if (!part.note) return part.note;
  return t(`taxonomy:groups.${groupId}.parts.${part.id}.note`, { defaultValue: part.note });
}
