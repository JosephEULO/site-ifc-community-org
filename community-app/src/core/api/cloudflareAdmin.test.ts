/**
 * Piece 5 of the move to Cloudflare (App-Switch-Map.md): the Super Admin's settings, against a stand-in data service.
 * They send what the data service needs and shape its answers the same way supabaseAdmin.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareAdmin';
import { setSessionToken } from './cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const admin = { member: { id: 'p0', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}` === k || `${method} ${path}`.startsWith(`${k}?`));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const forbidden: Answer = { status: 403, body: { error: 'forbidden' } };
const profile = { id: 'p1', handle: 'anareyes', display_name: 'Ana Reyes', pronouns: null, location: 'Newark, NJ', bio: '', avatar: null, banner: null,
  platform_role: 'member', open_to_collaborate: false, handle_changed_at: null, created_at: '2026-01-02T00:00:00.000Z', show_avatar: true, is_ai: false, ai_tag: true, is_demo: false,
  profile_roles: [{ role_id: 'actor', rank: 1, display_label: null }] };
const spaceRow = { id: 's1', slug: 'crew', name: 'Crew Room', tagline: 'Grips', description: '', visibility: 'members', accent: 'tungsten', cover: null, icon: null,
  kind: 'group', banner_shade: 35, show_avatar: true, space_moderators: [{ profile_id: 'p1' }, { profile_id: 'gone' }],
  space_modules: [{ module_id: 'events', enabled: false }], space_members: [{ count: 4 }] };
const roleRow = { id: 'gaffer', label: 'Gaffer', category_id: 'filmmaker', department_id: 'camera', aliases: ['lighting'], display_labels: [], portfolio_sections: ['reel'], active: true, custom: true };

describe('module switches', () => {
  it('reads the switches for ModuleSync, keeping only modules the app knows', async () => {
    script['GET /modules'] = { body: [{ id: 'messages', enabled: false }, { id: 'events', enabled: true }, { id: 'open_join', enabled: false }] };
    expect(await cf.loadModuleSwitches()).toEqual({ messages: false, events: true });
    script['GET /modules'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.loadModuleSwitches()).toBeNull();
  });

  it('turns community and Room switches on and off, with the Supabase words for someone who isn’t the Super Admin', async () => {
    script['POST /admin/modules/events'] = { body: true };
    expect(await cf.setCommunityModule(admin, 'events', false)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)).toMatchObject({ url: '/admin/modules/events', method: 'POST', body: { on: false } });
    script['POST /admin/modules/newsletter'] = refusal('Save the Brevo API key, sender email and sender name in Admin, API keys first.');
    expect(await cf.setCommunityModule(admin, 'newsletter', true)).toEqual({ ok: false, errors: ['Save the Brevo API key, sender email and sender name in Admin, API keys first.'] });
    script['POST /admin/modules/messages'] = forbidden;
    expect(await cf.setCommunityModule(admin, 'messages', true)).toEqual({ ok: false, errors: ['Only the Super Admin can change this.'] });
    script['POST /admin/spaces/s1/modules/discussions'] = { body: true };
    expect(await cf.setSpaceModule(admin, 's1', 'discussions', false)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ on: false });
  });
});

describe('who can use each module', () => {
  it('reads the saved tier rules for ModuleSync, keeping only tiered modules and rules the app understands', async () => {
    script['GET /module-access'] = { body: [
      { id: 'talent', rule: { kind: 'min', tier: 'filmmaker', below: 'view' } },
      { id: 'live', rule: { kind: 'pick', tiers: [], below: 'locked' } },
      { id: 'resources', rule: { kind: 'min', tier: 'talent', below: 'view' } },
      { id: 'jobs', rule: { kind: 'min', tier: 'nobody', below: 'view' } },
    ] };
    expect(await cf.loadModuleAccess()).toEqual({ talent: { kind: 'min', tier: 'filmmaker', below: 'view' }, live: { kind: 'pick', tiers: [], below: 'locked' } });
    script['GET /module-access'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.loadModuleAccess()).toBeNull();
  });

  it('saves a Super Admin’s rule on the data service and keeps it for the panel; a refusal says so', async () => {
    const { adminStore } = await import('./adminStore');
    const rule = { kind: 'min', tier: 'community', below: 'view' } as const;
    script['POST /admin/module-access/talent'] = { body: rule };
    expect(await cf.setModuleAccess(admin, 'talent', rule)).toEqual({ ok: true, value: rule });
    expect(calls.at(-1)).toMatchObject({ url: '/admin/module-access/talent', method: 'POST', body: { rule } });
    expect(adminStore.moduleAccess('talent')).toEqual(rule);
    script['POST /admin/module-access/jobs'] = forbidden;
    expect(await cf.setModuleAccess(admin, 'jobs', rule)).toEqual({ ok: false, errors: ['Only the Super Admin can change this.'] });
    const before = calls.length;
    expect(await cf.setModuleAccess(admin, 'jobs', { kind: 'min', tier: 'nobody', below: 'view' } as never)).toEqual({ ok: false, errors: ['Choose which tiers can use it.'] });
    expect(calls.length, 'a bad rule never leaves the browser').toBe(before);
  });
});

describe('the settings page', () => {
  it('shapes switches, Rooms, moderators and roles as the Supabase version did', async () => {
    script['GET /admin/settings'] = { body: { modules: [{ id: 'messages', enabled: false }], spaces: [spaceRow], people: [profile], roles: [roleRow], holders: [{ role_id: 'gaffer', holders: 3 }] } };
    const s = (await cf.getAdminSettings(admin))!;
    expect(s.modules.find((m) => m.id === 'messages')!.on).toBe(false);
    expect(s.modules.find((m) => m.id === 'events')!.on).toBe(true);
    expect(s.modules.find((m) => m.id === 'badges')!.on).toBe(false);
    expect(s.spaces).toHaveLength(1);
    expect(s.spaces[0]!.space).toMatchObject({ id: 's1', slug: 'crew', name: 'Crew Room', memberCount: 4, moderatorIds: ['p1', 'gone'], modules: { events: false } });
    expect(s.spaces[0]!.modules.map((m) => [m.id, m.on])).toEqual([['activity', true], ['events', false], ['members_list', true], ['discussions', true],
      // The Room features (Nov 29) have no row here, so they read as off.
      ['welcome', false], ['resources', false], ['rough_cuts', false], ['challenges', false], ['casting_jobs', false], ['live', false], ['room_chat', false], ['showcase', false]]);
    expect(s.spaces[0]!.moderators.map((m) => m.handle)).toEqual(['anareyes']);
    expect(s.spaces[0]!.memberCount).toBe(4);
    expect(s.roles).toEqual([{ role: { id: 'gaffer', label: 'Gaffer', categoryId: 'filmmaker', active: true, department: 'camera', aliases: ['lighting'], portfolioSections: ['reel'] }, custom: true, holders: 3 }]);
    script['GET /admin/settings'] = forbidden;
    expect(await cf.getAdminSettings(admin)).toBeNull();
  });
});

describe('Room settings and new Rooms', () => {
  it('sends only what changed, refuses application-only like Supabase did, and maps the saved Room', async () => {
    expect(await cf.updateSpaceSettings(admin, 's1', { visibility: 'application' })).toEqual({ ok: false, errors: ['Only Indie Film Lab uses applications.'] });
    expect(calls).toHaveLength(0);
    script['POST /admin/spaces/s1/settings'] = { body: { ...spaceRow, name: 'Crew Lounge', space_members: undefined } };
    const r = await cf.updateSpaceSettings(admin, 's1', { name: '  Crew Lounge ', moderatorIds: ['p1', 'p1'] });
    expect(calls.at(-1)!.body).toEqual({ name: 'Crew Lounge', moderatorIds: ['p1'] });
    expect(r.ok && r.value).toMatchObject({ id: 's1', name: 'Crew Lounge', memberCount: 0 });
    script['POST /admin/spaces/lab/settings'] = refusal('Indie Film Lab always stays application only.');
    expect(await cf.updateSpaceSettings(admin, 'lab', { visibility: 'public' })).toEqual({ ok: false, errors: ['Indie Film Lab always stays application only.'] });
  });

  it('creates a Room with its switches in one call', async () => {
    script['POST /admin/spaces'] = { body: { ...spaceRow, id: 's9', slug: 'night-shoots', name: 'Night Shoots' } };
    const input = { name: 'Night Shoots', tagline: 'After dark', description: 'For night crews.', visibility: 'members' as const, moderatorIds: ['p1'], modules: { events: false } };
    const r = await cf.createSpace(admin, input);
    expect(calls.at(-1)!.body).toEqual(input);
    expect(r.ok && r.value).toMatchObject({ id: 's9', slug: 'night-shoots', memberCount: 4 });
    script['POST /admin/spaces'] = forbidden;
    expect(await cf.createSpace(admin, input)).toEqual({ ok: false, errors: ['Only the Super Admin can create a Room directly. Members can request one.'] });
  });
});

describe('the audit log and the roles editor', () => {
  it('maps audit lines with their actor, before and after', async () => {
    script['GET /admin/audit'] = { body: [
      { id: 7, at: '2026-11-20T10:00:00.000Z', area: 'space', summary: 'Edited the Room Crew', detail: 'Who can join: members to private', before: { visibility: 'members' }, after: { visibility: 'private' },
        actor: { id: 'p0', handle: 'joeadmin', display_name: 'Joseph', avatar: null, platform_role: 'super_admin', profile_roles: [] } },
      { id: 6, at: '2026-11-20T09:00:00.000Z', area: 'module', summary: 'Turned on events', detail: null, before: null, after: null, actor: null },
    ] };
    const log = (await cf.getAuditLog(admin))!;
    expect(log[0]).toMatchObject({ id: '7', area: 'space', summary: 'Edited the Room Crew', detail: 'Who can join: members to private', before: { visibility: 'members' }, after: { visibility: 'private' } });
    expect(log[0]!.actor!.handle).toBe('joeadmin');
    expect(log[1]).toEqual({ id: '6', at: '2026-11-20T09:00:00.000Z', area: 'module', summary: 'Turned on events', actor: undefined, before: null, after: null });
    script['GET /admin/audit'] = forbidden;
    expect(await cf.getAuditLog(admin)).toBeNull();
  });

  it('adds, edits, retires and renames, passing the data service’s words through', async () => {
    expect(await cf.addRole(admin, { label: 'G', categoryId: 'filmmaker', aliases: '', portfolioSections: [] })).toEqual({ ok: false, errors: ['Role names need 2 to 60 characters.'] });
    script['POST /admin/roles'] = { body: roleRow };
    const added = await cf.addRole(admin, { label: ' Gaffer ', categoryId: 'filmmaker', department: 'camera', aliases: 'lighting', portfolioSections: ['reel'] });
    expect(calls.at(-1)!.body).toEqual({ label: 'Gaffer', categoryId: 'filmmaker', department: 'camera', aliases: 'lighting', portfolioSections: ['reel'] });
    expect(added).toEqual({ ok: true, value: { id: 'gaffer', label: 'Gaffer', categoryId: 'filmmaker', active: true, department: 'camera', aliases: ['lighting'], portfolioSections: ['reel'] } });
    script['POST /admin/roles/gaffer'] = { body: { ...roleRow, label: 'Chief LX', department_id: null } };
    const edited = await cf.editRole(admin, 'gaffer', { label: 'Chief LX', categoryId: 'filmmaker', department: '' });
    expect(calls.at(-1)!.body).toEqual({ label: 'Chief LX', categoryId: 'filmmaker', department: '' });
    expect(edited.ok && edited.value.department).toBeUndefined();
    script['POST /admin/roles/actor/retired'] = refusal('Each category needs at least one role on offer.');
    expect(await cf.setRoleRetired(admin, 'actor', true)).toEqual({ ok: false, errors: ['Each category needs at least one role on offer.'] });
    expect(calls.at(-1)!.body).toEqual({ retired: true });
    script['POST /admin/role-groups/department/camera'] = { body: true };
    expect(await cf.renameRoleGroup(admin, 'department', 'camera', ' Camera & Lighting ')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ name: 'Camera & Lighting' });
    expect(await cf.renameRoleGroup(admin, 'category', 'actor', 'A')).toEqual({ ok: false, errors: ['Names need 2 to 40 characters.'] });
  });
});

describe('members', () => {
  it('adds a member by email invite and maps the new profile', async () => {
    script['POST /admin/members'] = { body: { member: { ...profile, id: 'p7', handle: 'cyward', display_name: 'Cy Ward' } } };
    const r = await cf.addMember(admin, { displayName: 'Cy Ward', email: 'cy@example.com', primaryRoleId: 'director', otherRoleIds: ['', 'actor'], tierId: 'filmmaker', spaceIds: ['s1'] });
    expect(calls.at(-1)!.body).toEqual({ displayName: 'Cy Ward', email: 'cy@example.com', handle: '', location: '', roleIds: ['director', 'actor'], tier: 'filmmaker', spaceIds: ['s1'] });
    expect(r.ok && r.value).toMatchObject({ id: 'p7', handle: 'cyward', displayName: 'Cy Ward', fictional: false });
    script['POST /admin/members'] = { status: 409, body: { error: 'refused', errors: ['Someone already has an account with that email address.'] } };
    expect(await cf.addMember(admin, { displayName: 'Cy', email: 'cy@example.com', primaryRoleId: 'actor', otherRoleIds: [], tierId: 'community', spaceIds: [] }))
      .toEqual({ ok: false, errors: ['Someone already has an account with that email address.'] });
    script['POST /admin/members'] = forbidden;
    expect(await cf.addMember(admin, { displayName: 'Cy', email: 'cy@example.com', primaryRoleId: 'actor', otherRoleIds: [], tierId: 'community', spaceIds: [] }))
      .toEqual({ ok: false, errors: ['Only the Super Admin adds members.'] });
  });

  it('changes a sign-in email, and passes on the plain refusal of a reset link', async () => {
    script['POST /admin/members/p1/sign-in'] = { body: { ok: true } };
    expect(await cf.changeMemberSignIn(admin, 'p1', { kind: 'email', email: 'ana.new@example.com' })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ kind: 'email', email: 'ana.new@example.com' });
    const words = 'Members sign in with a code we email them, so there’s no password to reset. To help someone sign in, change their sign-in email instead.';
    script['POST /admin/members/p1/sign-in'] = refusal(words);
    expect(await cf.changeMemberSignIn(admin, 'p1', { kind: 'reset_link' })).toEqual({ ok: false, errors: [words] });
    script['POST /admin/members/p1/sign-in'] = forbidden;
    expect(await cf.changeMemberSignIn(admin, 'p1', { kind: 'reset_link' })).toEqual({ ok: false, errors: ['Only the Super Admin can change a member’s sign-in.'] });
  });
});
