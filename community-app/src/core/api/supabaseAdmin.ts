/**
 * Milestone 7: the Super Admin's settings on the real backend. Module switches, Space settings,
 * the roles editor, the audit log (with before and after) and adding a member by email invite.
 * Row-level security and the database's audit triggers do the checking and the logging; these
 * functions only shape the data for the screens, the same as their mock twins in mockApi.ts.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import type { WriteResult } from '../profile/schema';
import type { Member, Space } from '../types';
import type { ProfessionalRole } from '../taxonomy';
import { COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT, SPACE_MODULES, spaceModuleDefault, type CommunityModuleId, type SpaceModuleId, type SpaceSettings } from './adminStore';
import type * as Mock from './mockApi';
import { supabase } from './supabaseClient';
import { PROFILE_SELECT, toMember, toSpace, withLocations, type SpaceRow } from './supabaseApi';

const fail = <T>(error: PostgrestError | string | null): WriteResult<T> =>
  ({ ok: false, errors: [typeof error === 'string' ? error : error?.message ?? 'Something went wrong. Try again.'] });
const DENIED = 'Only the Super Admin can change this.';
const ADMIN_SPACE_SELECT = '*, space_moderators(profile_id), space_modules(module_id, enabled), space_members(count)';

interface RoleRow { id: string; label: string; category_id: string; department_id: string | null; aliases: string[]; display_labels: string[]; portfolio_sections: string[]; active: boolean; custom: boolean }

export function toRole(r: RoleRow): ProfessionalRole {
  return {
    id: r.id, label: r.label, categoryId: r.category_id, active: r.active,
    ...(r.department_id ? { department: r.department_id } : {}),
    aliases: r.aliases ?? [], ...(r.display_labels?.length ? { displayLabels: r.display_labels } : {}),
    portfolioSections: r.portfolio_sections ?? [],
  } as ProfessionalRole;
}

/**
 * How many members hold each role, counted by the database (code check M8). Downloading every assignment hit the API's
 * 1,000-row cap. Until file 47 has been run, the assignments are counted here as before.
 */
async function roleHolderCounts(): Promise<Map<string, number>> {
  const counted = await supabase().rpc('role_holder_counts');
  if (!counted.error && Array.isArray(counted.data)) {
    return new Map((counted.data as { role_id: string; holders: number | string }[]).map((r) => [r.role_id, Number(r.holders)]));
  }
  const { data } = await supabase().from('profile_roles').select('role_id');
  const counts = new Map<string, number>();
  for (const h of data ?? []) counts.set(h.role_id as string, (counts.get(h.role_id as string) ?? 0) + 1);
  return counts;
}

export const getAdminSettings: typeof Mock.getAdminSettings = async () => {
  const db = supabase();
  const [mods, spaces, roles, holders] = await Promise.all([
    db.from('community_modules').select('id, enabled'),
    db.from('spaces').select(ADMIN_SPACE_SELECT).order('name'),
    db.from('roles').select('*').order('label'),
    roleHolderCounts(),
  ]);
  if (mods.error || spaces.error || roles.error) return null;
  const on = new Map((mods.data ?? []).map((m) => [m.id as string, m.enabled as boolean]));
  const spaceRows = (spaces.data ?? []) as (SpaceRow & { space_members?: { count: number }[] })[];
  const moderatorIds = [...new Set(spaceRows.flatMap((s) => (s.space_moderators ?? []).map((m) => m.profile_id)))];
  const { data: modProfiles } = moderatorIds.length
    ? await db.from('profiles').select(PROFILE_SELECT).in('id', moderatorIds)
    : { data: [] };
  const people = new Map((await withLocations((modProfiles ?? []) as { id: string }[])).map((p) => [p.id, toMember(p as never)]));
  const counts = new Map<string, number>();
  for (const [roleId, n] of holders) counts.set(roleId, n);
  return {
    modules: COMMUNITY_MODULES.map((m) => ({ ...m, on: on.get(m.id) ?? !MODULES_OFF_BY_DEFAULT.has(m.id) })),
    spaces: spaceRows.map((row) => {
      const space = toSpace(row);
      const switches = new Map((row.space_modules ?? []).map((m) => [m.module_id, m.enabled]));
      return {
        space,
        modules: SPACE_MODULES.map((m) => ({ ...m, on: switches.get(m.id) ?? spaceModuleDefault(m.id) })),
        moderators: (row.space_moderators ?? []).map((m) => people.get(m.profile_id)).filter((m): m is Member => Boolean(m)),
        memberCount: row.space_members?.[0]?.count ?? 0,
      };
    }),
    roles: ((roles.data ?? []) as RoleRow[]).map((r) => ({ role: toRole(r), custom: r.custom, holders: counts.get(r.id) ?? 0 })),
  };
};

export const setCommunityModule: typeof Mock.setCommunityModule = async (_claimed, id: CommunityModuleId, on) => {
  const { data, error } = await supabase().from('community_modules').update({ enabled: on, updated_at: new Date().toISOString() }).eq('id', id).select('id');
  if (error) return fail(error);
  return data?.length ? { ok: true, value: true } : fail(DENIED);
};

export const setSpaceModule: typeof Mock.setSpaceModule = async (_claimed, spaceId, id: SpaceModuleId, on) => {
  const { error } = await supabase().from('space_modules').upsert({ space_id: spaceId, module_id: id, enabled: on }, { onConflict: 'space_id,module_id' });
  return error ? fail(error) : { ok: true, value: true };
};

export const updateSpaceSettings: typeof Mock.updateSpaceSettings = async (_claimed, spaceId, patch: SpaceSettings) => {
  const db = supabase();
  const change: Record<string, unknown> = {};
  if (patch.name !== undefined) change.name = patch.name.trim();
  if (patch.tagline !== undefined) change.tagline = patch.tagline.trim();
  if (patch.description !== undefined) change.description = patch.description;
  if (patch.visibility !== undefined) {
    if (patch.visibility === 'application') return fail('Only Indie Film Lab uses applications.');
    change.visibility = patch.visibility;
  }
  if (Object.keys(change).length) {
    const { data, error } = await db.from('spaces').update(change).eq('id', spaceId).select('id');
    if (error) return fail(/lab_is_application_only/.test(error.message) ? 'Indie Film Lab always stays application only.' : error);
    if (!data?.length) return fail(DENIED);
  }
  if (patch.moderatorIds !== undefined) {
    const ids = [...new Set(patch.moderatorIds)];
    if (ids.length > 10) return fail('A Room can have up to 10 moderators.');
    const { data: now, error } = await db.from('space_moderators').select('profile_id').eq('space_id', spaceId);
    if (error) return fail(error);
    const current = new Set((now ?? []).map((r) => r.profile_id as string));
    const gone = [...current].filter((id) => !ids.includes(id));
    const added = ids.filter((id) => !current.has(id));
    if (gone.length) { const r = await db.from('space_moderators').delete().eq('space_id', spaceId).in('profile_id', gone); if (r.error) return fail(r.error); }
    if (added.length) { const r = await db.from('space_moderators').insert(added.map((profile_id) => ({ space_id: spaceId, profile_id }))); if (r.error) return fail(r.error); }
  }
  const { data: row, error } = await db.from('spaces').select('*, space_moderators(profile_id), space_modules(module_id, enabled)').eq('id', spaceId).single();
  return error || !row ? fail(error) : { ok: true, value: toSpace(row as SpaceRow) as Space };
};

interface AuditDbRow { id: number; at: string; area: Mock.AuditRow['area']; summary: string; detail: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; actor: Parameters<typeof toMember>[0] | null }

export function toAuditRow(r: AuditDbRow): Mock.AuditRow {
  return {
    id: String(r.id), at: r.at, area: r.area, summary: r.summary, actor: r.actor ? toMember(r.actor) : undefined,
    ...(r.detail ? { detail: r.detail } : {}), before: r.before, after: r.after,
  };
}

export const getAuditLog: typeof Mock.getAuditLog = async () => {
  const { data, error } = await supabase().from('audit_log')
    .select('id, at, area, summary, detail, before, after, actor:profiles!audit_log_actor_id_fkey(id, handle, display_name, avatar, platform_role, profile_roles(*))')
    .order('at', { ascending: false }).limit(300);
  if (error) return null;
  return ((data ?? []) as unknown as AuditDbRow[]).map(toAuditRow);
};

const roleId = (label: string) => label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const addRole: typeof Mock.addRole = async (_claimed, input) => {
  const label = input.label.trim();
  if (label.length < 2 || label.length > 60) return fail('Role names need 2 to 60 characters.');
  const aliases = input.aliases.split(',').map((a) => a.trim()).filter(Boolean).slice(0, 10);
  const { data, error } = await supabase().from('roles').insert({
    id: roleId(label), label, category_id: input.categoryId, department_id: input.department || null, aliases,
    portfolio_sections: input.portfolioSections, custom: true,
  }).select('*').single();
  if (error) return fail(error.code === '23505' ? 'There’s already a role with that name.' : error);
  return { ok: true, value: toRole(data as RoleRow) };
};

export const setRoleRetired: typeof Mock.setRoleRetired = async (_claimed, id, retired) => {
  const { data, error } = await supabase().from('roles').update({ active: !retired }).eq('id', id).select('id');
  if (error) return fail(error);
  return data?.length ? { ok: true, value: true } : fail(DENIED);
};

export const editRole: typeof Mock.editRole = async (_claimed, id, change) => {
  const label = change.label.trim();
  if (label.length < 2 || label.length > 60) return fail('Role names need 2 to 60 characters.');
  const { data, error } = await supabase().from('roles').update({ label, category_id: change.categoryId, department_id: change.department || null }).eq('id', id).select('*');
  if (error) return fail(error);
  return data?.length ? { ok: true, value: toRole(data[0] as RoleRow) } : fail(DENIED);
};

export const renameRoleGroup: typeof Mock.renameRoleGroup = async (_claimed, kind, id, name) => {
  const label = name.trim();
  if (label.length < 2 || label.length > 40) return fail('Names need 2 to 40 characters.');
  const { data, error } = await supabase().from(kind === 'department' ? 'departments' : 'role_categories').update({ label }).eq('id', id).select('id');
  if (error) return fail(error);
  return data?.length ? { ok: true, value: true } : fail(DENIED);
};

/** Adds a member by email invite (the invite-member Edge Function). Nobody chooses a password for them. */
export const addMember: typeof Mock.addMember = async (_claimed, input) => {
  const db = supabase();
  const { data, error } = await db.functions.invoke('invite-member', {
    body: {
      displayName: input.displayName, email: input.email, handle: input.handle ?? '', location: input.location ?? '',
      roleIds: [input.primaryRoleId, ...input.otherRoleIds].filter(Boolean), tier: input.tierId, spaceIds: input.spaceIds,
    },
  });
  if (error || !data?.member?.id) {
    let errors = ['The member couldn’t be added. Try again.'];
    try { const body = await (error as { context?: Response })?.context?.json(); if (Array.isArray(body?.errors)) errors = body.errors; } catch { /* keep the plain message */ }
    return { ok: false, errors };
  }
  const { data: row, error: readError } = await db.from('profiles').select(PROFILE_SELECT).eq('id', data.member.id).single<{ id: string }>();
  return readError || !row ? fail(readError) : { ok: true, value: toMember((await withLocations([row]))[0] as never) };
};

/** The Super Admin changes a member's sign-in email or sends them a reset link (the manage-sign-in Edge Function). */
export const changeMemberSignIn: typeof Mock.changeMemberSignIn = async (_claimed, memberId, change) => {
  const { data, error } = await supabase().functions.invoke('manage-sign-in', { body: { member: memberId, ...change } });
  if (error || !data?.ok) {
    let errors = ['The sign-in couldn’t be changed. Try again.'];
    try { const body = await (error as { context?: Response })?.context?.json(); if (Array.isArray(body?.errors)) errors = body.errors; } catch { /* keep the plain message */ }
    return { ok: false, errors };
  }
  return { ok: true, value: true };
};

/** The Super Admin makes a Space directly (create_space; members request one instead, Joey's mockup 07, 2026-11-16). */
export const createSpace: typeof Mock.createSpace = async (claimed, input) => {
  const { data, error } = await supabase().rpc('create_space', { name: input.name, tagline: input.tagline, description: input.description,
    visibility: input.visibility, moderators: input.moderatorIds, topics: [] });
  if (error) return fail(error);
  const made = data as { id: string; slug: string };
  for (const m of SPACE_MODULES) if (input.modules[m.id] === false) await setSpaceModule(claimed, made.id, m.id, false);
  const { data: row } = await supabase().from('spaces').select('*, space_moderators(profile_id), space_modules(module_id, enabled), space_members(count)')
    .eq('id', made.id).single<SpaceRow>();
  return row ? { ok: true, value: toSpace(row) } : fail('The Room was made. Refresh the page to see it.');
};
