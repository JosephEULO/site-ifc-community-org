/**
 * The Super Admin's settings on the Cloudflare data service (piece 5 of App-Switch-Map.md): module switches, Space
 * settings and new Spaces, the roles editor, the audit log, adding a member by email invite and changing a member's
 * sign-in email. The data service follows the rules supabaseAdmin.ts relied on (row rules, the audit triggers, create_space,
 * role_holder_counts and the invite-member and manage-sign-in Edge Functions) and answers in the same row shapes, so
 * these map through the same toMember, toSpace, toRole and toAuditRow and the screens get identical objects.
 * There are no passwords on Cloudflare: an added member signs in with a code emailed to the address given, and a reset
 * link is refused plainly by the data service.
 */
import type { WriteResult } from '../profile/schema';
import type { Member } from '../types';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT, SPACE_MODULES, spaceModuleDefault, type CommunityModuleId } from './adminStore';
import { isAccessModule, validRule, type AccessModuleId, type AccessRule } from '../membership/moduleAccess';
import type * as Mock from './mockApi';
import { call, type DataError } from './cloudflareClient';
import { toMember, toSpace, type ProfileRow, type SpaceRow } from './supabaseApi';
import { toAuditRow, toRole } from './supabaseAdmin';

type RoleRow = Parameters<typeof toRole>[0];
type AuditDbRow = Parameters<typeof toAuditRow>[0];
type Answer<T> = { ok: true; value: T } | { ok: false; error: DataError };

const DENIED = 'Only the Super Admin can change this.';
const id = (s: string) => encodeURIComponent(s);
const fail = <T>(e: string): WriteResult<T> => ({ ok: false, errors: [e] });
/** A refusal in the data service's own words; someone who isn't the Super Admin gets the words Supabase gave them. */
const refused = <T>(r: { ok: false; error: DataError }, denied = DENIED): WriteResult<T> =>
  ({ ok: false, errors: r.error.status === 401 || r.error.status === 403 ? [denied] : r.error.errors });
const done = (r: Answer<unknown>, denied = DENIED): WriteResult<true> => (r.ok ? { ok: true, value: true } : refused(r, denied));

// Module switches ---------------------------------------------------------------------------------------------------

/** The community-wide switches as the data service holds them, for ModuleSync on Cloudflare; null when unreadable. */
export async function loadModuleSwitches(): Promise<Record<string, boolean> | null> {
  const r = await call<{ id: string; enabled: boolean }[]>('/modules');
  if (!r.ok || !Array.isArray(r.value)) return null;
  const known = new Set<string>(COMMUNITY_MODULES.map((m) => m.id));
  return Object.fromEntries(r.value.filter((m) => known.has(m.id)).map((m) => [m.id, m.enabled === true]));
}

// Who can use each module -------------------------------------------------------------------------------------------

/** Every module's tier rule as the data service holds it (module_access), for ModuleSync on Cloudflare; null when unreadable. */
export async function loadModuleAccess(): Promise<Partial<Record<AccessModuleId, AccessRule>> | null> {
  const r = await call<{ id: string; rule: AccessRule }[]>('/module-access');
  if (!r.ok || !Array.isArray(r.value)) return null;
  return Object.fromEntries(r.value.filter((m) => isAccessModule(m.id) && m.rule && validRule(m.rule)).map((m) => [m.id, m.rule]));
}

/** "Who can use it" in Admin, Modules: saved on the data service, where every module check reads it. Any Super Admin may
 *  change it; the saved rule is kept here at once so the panel and the menus show it without waiting for ModuleSync. */
export const setModuleAccess: typeof Mock.setModuleAccess = async (_claimed, moduleId, rule) => {
  if (!validRule(rule)) return fail('Choose which tiers can use it.');
  const r = await call<AccessRule>(`/admin/module-access/${id(moduleId)}`, { body: { rule } });
  if (!r.ok) return refused(r);
  const saved = r.value && validRule(r.value) ? r.value : rule;
  adminStore.setModuleAccess(moduleId, saved);
  return { ok: true, value: saved };
};

// The settings page -------------------------------------------------------------------------------------------------

interface SettingsAnswer {
  modules: { id: string; enabled: boolean }[];
  spaces: SpaceRow[];
  people: ProfileRow[];
  roles: RoleRow[];
  holders: { role_id: string; holders: number }[];
}

export const getAdminSettings: typeof Mock.getAdminSettings = async () => {
  const r = await call<SettingsAnswer>('/admin/settings');
  if (!r.ok || !r.value) return null;
  const { modules, spaces, people, roles, holders } = r.value;
  const on = new Map(modules.map((m) => [m.id, m.enabled]));
  const byId = new Map(people.map((p) => [p.id, toMember(p)]));
  const counts = new Map(holders.map((h) => [h.role_id, Number(h.holders)]));
  return {
    modules: COMMUNITY_MODULES.map((m) => ({ ...m, on: on.get(m.id) ?? !MODULES_OFF_BY_DEFAULT.has(m.id) })),
    spaces: spaces.map((row) => {
      const switches = new Map((row.space_modules ?? []).map((m) => [m.module_id, m.enabled]));
      return {
        space: toSpace(row),
        modules: SPACE_MODULES.map((m) => ({ ...m, on: switches.get(m.id) ?? spaceModuleDefault(m.id) })),
        moderators: (row.space_moderators ?? []).map((m) => byId.get(m.profile_id)).filter((m): m is Member => Boolean(m)),
        memberCount: row.space_members?.[0]?.count ?? 0,
      };
    }),
    roles: roles.map((role) => ({ role: toRole(role), custom: role.custom, holders: counts.get(role.id) ?? 0 })),
  };
};

export const setCommunityModule: typeof Mock.setCommunityModule = async (_claimed, moduleId: CommunityModuleId, on) =>
  done(await call(`/admin/modules/${id(moduleId)}`, { body: { on } }));

export const setSpaceModule: typeof Mock.setSpaceModule = async (_claimed, spaceId, moduleId, on) =>
  done(await call(`/admin/spaces/${id(spaceId)}/modules/${id(moduleId)}`, { body: { on } }));

export const updateSpaceSettings: typeof Mock.updateSpaceSettings = async (_claimed, spaceId, patch) => {
  const change: Record<string, unknown> = {};
  if (patch.name !== undefined) change.name = patch.name.trim();
  if (patch.tagline !== undefined) change.tagline = patch.tagline.trim();
  if (patch.description !== undefined) change.description = patch.description;
  if (patch.visibility !== undefined) {
    if (patch.visibility === 'application') return fail('Only Indie Film Lab uses applications.');
    change.visibility = patch.visibility;
  }
  if (patch.moderatorIds !== undefined) change.moderatorIds = [...new Set(patch.moderatorIds)];
  const r = await call<SpaceRow>(`/admin/spaces/${id(spaceId)}/settings`, { body: change });
  return r.ok ? { ok: true, value: toSpace(r.value) } : refused(r);
};

/** The Super Admin makes a Space directly; the switches the form turned off are set in the same step. */
export const createSpace: typeof Mock.createSpace = async (_claimed, input) => {
  const r = await call<SpaceRow>('/admin/spaces', {
    body: { name: input.name, tagline: input.tagline, description: input.description, visibility: input.visibility, moderatorIds: input.moderatorIds, modules: input.modules },
  });
  return r.ok ? { ok: true, value: toSpace(r.value) } : refused(r, 'Only the Super Admin can create a Room directly. Members can request one.');
};

// The audit log -----------------------------------------------------------------------------------------------------

export const getAuditLog: typeof Mock.getAuditLog = async () => {
  const r = await call<AuditDbRow[]>('/admin/audit');
  return r.ok && Array.isArray(r.value) ? r.value.map(toAuditRow) : null;
};

// The roles editor --------------------------------------------------------------------------------------------------

export const addRole: typeof Mock.addRole = async (_claimed, input) => {
  const label = input.label.trim();
  if (label.length < 2 || label.length > 60) return fail('Role names need 2 to 60 characters.');
  const r = await call<RoleRow>('/admin/roles', {
    body: { label, categoryId: input.categoryId, department: input.department || '', aliases: input.aliases, portfolioSections: input.portfolioSections },
  });
  return r.ok ? { ok: true, value: toRole(r.value) } : refused(r);
};

export const setRoleRetired: typeof Mock.setRoleRetired = async (_claimed, roleId, retired) =>
  done(await call(`/admin/roles/${id(roleId)}/retired`, { body: { retired } }));

export const editRole: typeof Mock.editRole = async (_claimed, roleId, change) => {
  const label = change.label.trim();
  if (label.length < 2 || label.length > 60) return fail('Role names need 2 to 60 characters.');
  const r = await call<RoleRow>(`/admin/roles/${id(roleId)}`, { body: { label, categoryId: change.categoryId, department: change.department || '' } });
  return r.ok ? { ok: true, value: toRole(r.value) } : refused(r);
};

export const renameRoleGroup: typeof Mock.renameRoleGroup = async (_claimed, kind, groupId, name) => {
  const label = name.trim();
  if (label.length < 2 || label.length > 40) return fail('Names need 2 to 40 characters.');
  return done(await call(`/admin/role-groups/${id(kind)}/${id(groupId)}`, { body: { name: label } }));
};

// Members -----------------------------------------------------------------------------------------------------------

/** Adds a member by email invite. Nobody chooses a password: they sign in with a code emailed to this address. */
export const addMember: typeof Mock.addMember = async (_claimed, input) => {
  const r = await call<{ member: ProfileRow | null }>('/admin/members', {
    body: {
      displayName: input.displayName, email: input.email, handle: input.handle ?? '', location: input.location ?? '',
      roleIds: [input.primaryRoleId, ...input.otherRoleIds].filter(Boolean), tier: input.tierId, spaceIds: input.spaceIds,
    },
  });
  if (!r.ok) return refused(r, 'Only the Super Admin adds members.');
  return r.value?.member ? { ok: true, value: toMember(r.value.member) } : fail('The member couldn’t be added. Try again.');
};

/** The Super Admin changes a member's sign-in email. A reset link is refused by the data service: there are no passwords. */
export const changeMemberSignIn: typeof Mock.changeMemberSignIn = async (_claimed, memberId, change) =>
  done(await call(`/admin/members/${id(memberId)}/sign-in`, { body: change }), 'Only the Super Admin can change a member’s sign-in.');
