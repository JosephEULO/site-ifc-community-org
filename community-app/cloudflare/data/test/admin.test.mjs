// Piece 5 on the data service: the Super Admin's settings (module switches, Space settings and new Spaces, the roles
// editor, the audit log, adding a member by email invite, changing a sign-in email) and the public module switch read.
// Each test names the Supabase rule, trigger, function or Edge Function it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '55555555-5555-4555-8555-000000000001';
const CREW = '55555555-5555-4555-8555-000000000002';
const LAB = '55555555-5555-4555-8555-000000000003';
const GONE = '55555555-5555-4555-8555-000000000004';

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  handle ??= 'ad' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const lines = async (sql, ...binds) => (await w.db.prepare(sql).bind(...binds).all()).results;

let admin; let mod; let ana; let ben; let bot;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', POSTHOG_PROJECT_TOKEN: 'phc_test' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'public', 'lounge', '2026-01-01')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'Grips and gaffers', 'members', 'group', '2026-01-02')").bind(CREW),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab', '2026-01-03')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at, trashed_at) values (?1, 'gone', 'Gone Space', 'public', 'group', '2026-01-04', '2026-02-01')").bind(GONE),
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('actor', 'Actor', 1), ('filmmaker', 'Filmmaker', 2)"),
    w.db.prepare("insert into departments (id, label, sort_order) values ('camera', 'Camera', 1), ('sound', 'Sound', 2)"),
    w.db.prepare(`insert into roles (id, label, category_id, department_id, aliases, portfolio_sections) values
      ('actor', 'Actor', 'actor', null, '["performer"]', '["reel"]'),
      ('director', 'Director', 'filmmaker', null, '[]', '["films"]'),
      ('cinematographer', 'Cinematographer', 'filmmaker', 'camera', '["dp"]', '["reel"]')`),
  ]);
  admin = await person({ name: 'Joseph Admin', handle: 'joeadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  bot = await person({ name: 'Guide Bot', handle: 'guidebot', extra: { is_ai: 1 } });
  await w.db.batch([
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1), (?2, 'actor', 1), (?2, 'director', 2), (?3, 'actor', 1)").bind(ana.id, ben.id, bot.id),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2), (?1, ?3)').bind(CREW, ana.id, ben.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(CREW, ana.id),
  ]);
});
after(() => w?.mf.dispose());

test('everything here is the Super Admin’s alone, except reading the switches ("module switches are public")', async () => {
  for (const [method, path] of [['GET', '/admin/settings'], ['GET', '/admin/audit'], ['POST', '/admin/modules/events'], ['POST', '/admin/spaces'],
    ['POST', `/admin/spaces/${CREW}/settings`], ['POST', `/admin/spaces/${CREW}/modules/events`], ['POST', '/admin/roles'], ['POST', '/admin/roles/actor'],
    ['POST', '/admin/roles/actor/retired'], ['POST', '/admin/role-groups/category/actor'], ['POST', '/admin/members'], ['POST', `/admin/members/${ana.id}/sign-in`], ['POST', '/admin/module-access/talent']]) {
    assert.equal((await w.call(path, { method, token: mod.token, body: method === 'POST' ? {} : undefined })).status, 403, `${method} ${path} for a moderator`);
    assert.equal((await w.call(path, { method, body: method === 'POST' ? {} : undefined })).status, 401, `${method} ${path} for a visitor`);
  }
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('messages', 0)").run();
  const read = await get(null, '/modules');
  assert.equal(read.status, 200);
  assert.deepEqual(read.body.find((m) => m.id === 'messages'), { id: 'messages', enabled: false });
});

test('module switches: on, off, the audit line, the keys a free service needs, and Demo content’s guides (audit_settings, guard_service_module, demo_guides_follow_module)', async () => {
  assert.equal((await post(admin, '/admin/modules/events', { on: false })).body, true);
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'events'").first()).enabled, 0, 'a missing row is made');
  assert.equal((await post(admin, '/admin/modules/events', { on: false })).body, true);
  assert.equal((await post(admin, '/admin/modules/events', { on: true })).body, true);
  assert.deepEqual((await lines("select summary from audit_log where area = 'module' and summary like '%events' order by id")).map((r) => r.summary),
    ['Turned off events', 'Turned on events'], 'a switch set to what it already is writes nothing');

  // A look that starts off with no migration (reel_popup): no row until it is saved, and the first turn-on is a change.
  const reel = async () => (await lines("select summary from audit_log where area = 'module' and summary like '%reel_popup' order by id")).map((r) => r.summary);
  assert.equal(await w.db.prepare("select enabled from community_modules where id = 'reel_popup'").first(), null);
  assert.equal((await post(admin, '/admin/modules/reel_popup', { on: false })).body, true);
  assert.deepEqual(await reel(), [], 'off to off writes nothing');
  await w.db.prepare("delete from community_modules where id = 'reel_popup'").run();
  assert.equal((await post(admin, '/admin/modules/reel_popup', { on: true })).body, true);
  assert.deepEqual(await reel(), ['Turned on reel_popup']);
  assert.equal((await post(admin, '/admin/modules/reel_popup', { on: false })).body, true);
  assert.deepEqual(await reel(), ['Turned on reel_popup', 'Turned off reel_popup']);

  assert.deepEqual((await post(admin, '/admin/modules/newsletter', { on: true })).body.errors, ['Save the Brevo API key, sender email and sender name in Admin, API keys first.']);
  assert.equal((await post(admin, '/admin/modules/posthog', { on: true })).body, true, 'its key is saved');
  assert.equal((await post(admin, '/admin/modules/newsletter', { on: false })).body, true, 'turning one off needs no keys');
  assert.deepEqual((await post(admin, '/admin/modules/Bad-Id!', { on: true })).body.errors, ['Unknown module.']);

  const demo = await person({ name: 'Demo Dana', handle: 'demodana', extra: { is_demo: 1, is_ai: 1 } });
  await w.db.prepare("insert into guides (profile_id, guide_on) values (?1, 0), (?2, 0)").bind(demo.id, bot.id).run();
  await post(admin, '/admin/modules/demo_content', { on: true });
  assert.deepEqual((await lines('select profile_id, guide_on from guides order by guide_on desc')).map((g) => [g.profile_id, g.guide_on]), [[demo.id, 1], [bot.id, 0]]);
  await post(admin, '/admin/modules/demo_content', { on: false });
  assert.equal((await w.db.prepare('select guide_on from guides where profile_id = ?1').bind(demo.id).first()).guide_on, 0);
});

test('the settings page: switches, Spaces with moderators and counts, roles and their holders (getAdminSettings, role_holder_counts)', async () => {
  const s = (await get(admin, '/admin/settings')).body;
  assert.ok(s.modules.some((m) => m.id === 'events' && m.enabled === true));
  assert.deepEqual(s.spaces.map((x) => x.name), ['Crew Room', 'Indie Film Lab', 'The Lounge'], 'A to Z, trashed Spaces hidden');
  const crew = s.spaces.find((x) => x.id === CREW);
  assert.deepEqual(crew.space_moderators, [{ profile_id: ana.id }]);
  assert.deepEqual(crew.space_members, [{ count: 2 }]);
  assert.equal(crew.tagline, 'Grips and gaffers');
  assert.deepEqual(s.people.map((p) => p.handle), ['anareyes']);
  assert.deepEqual(s.people[0].profile_roles, [{ role_id: 'actor', rank: 1, display_label: null }]);
  const actor = s.roles.find((r) => r.id === 'actor');
  assert.deepEqual(actor, { id: 'actor', label: 'Actor', category_id: 'actor', department_id: null, aliases: ['performer'], display_labels: [], portfolio_sections: ['reel'], active: true, custom: false });
  assert.deepEqual(s.roles.map((r) => r.label), ['Actor', 'Cinematographer', 'Director']);
  const held = Object.fromEntries(s.holders.map((h) => [h.role_id, h.holders]));
  assert.deepEqual(held, { actor: 2, director: 1 }, 'AI accounts never count');
});

test('Space switches, with no audit line, as on Supabase ("super-admin switches Space modules")', async () => {
  assert.equal((await post(admin, `/admin/spaces/${CREW}/modules/events`, { on: false })).body, true);
  assert.equal((await post(admin, `/admin/spaces/${CREW}/modules/events`, { on: true })).body, true);
  assert.equal((await post(admin, `/admin/spaces/${CREW}/modules/discussions`, { on: false })).body, true);
  assert.deepEqual((await lines('select module_id, enabled from space_modules where space_id = ?1 order by module_id', CREW)), [{ module_id: 'discussions', enabled: 0 }, { module_id: 'events', enabled: 1 }]);
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/modules/polls`, { on: false })).body.errors, ['Unknown Space or module.']);
  assert.deepEqual((await post(admin, '/admin/spaces/55555555-5555-4555-8555-00000000ffff/modules/events', { on: false })).body.errors, ['Unknown Space or module.']);
});

test('Space settings: details, About, who can join, moderators and the audit lines (guard_space, lab_is_application_only, check_rich_text, audit_space)', async () => {
  const before = (await w.db.prepare('select count(*) as n from audit_log').first()).n;
  assert.deepEqual((await post(admin, `/admin/spaces/${LAB}/settings`, { visibility: 'public' })).body.errors, ['Indie Film Lab always stays application only.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/settings`, { visibility: 'application' })).body.errors, ['Only Indie Film Lab uses applications.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${LOUNGE}/settings`, { visibility: 'private' })).body.errors, ['The Lounge always stays public.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${GONE}/settings`, { name: 'Back' })).body.errors, ['Only the Super Admin can change this.'], 'trashed Spaces can’t be edited');
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/settings`, { description: '[x](javascript:alert(1))' })).body.errors,
    ['Links must be web addresses (https://) or email addresses (mailto:), with no password in them.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/settings`, { moderatorIds: Array.from({ length: 11 }, () => crypto.randomUUID()) })).body.errors, ['A Space can have up to 10 moderators.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/settings`, { moderatorIds: [bot.id] })).body.errors, ['AI accounts don\'t join or moderate Spaces.']);
  assert.deepEqual((await post(admin, `/admin/spaces/${CREW}/settings`, { moderatorIds: [crypto.randomUUID()] })).body.errors, ['Choose moderators from the member list.']);
  assert.equal((await w.db.prepare('select count(*) as n from audit_log').first()).n, before, 'refusals change nothing');

  const r = await post(admin, `/admin/spaces/${CREW}/settings`, { name: '  Crew Lounge  ', description: 'Where crew  meet.\r\n', visibility: 'private', moderatorIds: [ben.id, ben.id] });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Crew Lounge');
  assert.equal(r.body.description, 'Where crew  meet.');
  assert.equal(r.body.visibility, 'private');
  assert.deepEqual(r.body.space_moderators, [{ profile_id: ben.id }]);
  assert.ok(Array.isArray(r.body.space_modules));
  assert.equal(r.body.space_members, undefined, 'the read after saving has no member count, as on Supabase');
  const audit = await lines("select summary, detail, target_kind, target_id, before, after from audit_log where area = 'space' order by id desc limit 2");
  audit.reverse();
  assert.equal(audit[0].summary, 'Edited About for Crew Lounge');
  assert.equal(audit[0].target_kind, 'space');
  assert.equal(audit[0].target_id, CREW);
  assert.deepEqual(JSON.parse(audit[0].before), { name: 'Crew Room', description: '', visibility: 'members' });
  assert.deepEqual(JSON.parse(audit[0].after), { name: 'Crew Lounge', description: 'Where crew  meet.', visibility: 'private' });
  assert.equal(audit[1].summary, 'Edited the Space Crew Lounge');
  assert.equal(JSON.parse(audit[1].detail), 'Who can join: members to private');
  assert.equal(audit[1].target_kind, null, 'only the first line carries the change (write_audit)');

  const count = (await w.db.prepare('select count(*) as n from audit_log').first()).n;
  assert.equal((await post(admin, `/admin/spaces/${CREW}/settings`, { name: 'Crew Lounge', visibility: 'private' })).status, 200);
  assert.equal((await w.db.prepare('select count(*) as n from audit_log').first()).n, count, 'saving the same values writes no line');
  assert.equal((await post(admin, `/admin/spaces/${LAB}/settings`, { visibility: 'application', name: 'Indie Film Lab' })).status, 200, 'the Lab keeping its own setting is fine');
});

test('making a Space directly: checks, slug, moderators, switches and both audit lines (create_space, make_space, audit_space)', async () => {
  const base = { name: 'Night Shoots', tagline: 'After dark crews', description: 'For people who shoot at night.', visibility: 'members', moderatorIds: [], modules: {} };
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, name: 'No' })).body.errors, ['Space names need 3 to 60 characters.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, tagline: 'Hi' })).body.errors, ['Taglines need 5 to 120 characters.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, description: 'Short' })).body.errors, ['Descriptions need 10 to 600 characters.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, moderatorIds: [crypto.randomUUID()] })).body.errors, ['Choose moderators from the member list.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, visibility: 'application' })).body.errors, ['Choose who can join.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, name: 'crew lounge' })).body.errors, ['A Space with that name already exists.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, description: 'x'.repeat(700) })).body.errors, ['Descriptions can be up to 600 characters.']);
  assert.deepEqual((await post(admin, '/admin/spaces', { ...base, moderatorIds: [bot.id] })).body.errors, ['AI accounts don\'t join or moderate Spaces.']);

  const made = await post(admin, '/admin/spaces', { ...base, name: 'Lab', moderatorIds: [ana.id], modules: { events: false, activity: true, bogus: false } });
  assert.equal(made.status, 200);
  assert.equal(made.body.slug, 'lab-2', 'reserved slugs are skipped (new_space_slug)');
  assert.equal(made.body.kind, 'group');
  assert.deepEqual(made.body.space_moderators, [{ profile_id: ana.id }]);
  assert.deepEqual(made.body.space_modules, [{ module_id: 'events', enabled: false }]);
  assert.deepEqual(made.body.space_members, [{ count: 1 }], 'moderators are members too');
  const audit = await lines("select summary, target_kind, target_id, after from audit_log where area = 'space' order by id desc limit 2");
  assert.deepEqual(audit.reverse().map((a) => [a.summary, a.target_kind, a.target_id, a.after && JSON.parse(a.after)]),
    [['Created the Space Lab', null, null, null], ['Created a Space', 'space', made.body.id, { name: 'Lab' }]]);
});

test('the roles editor: add, edit, retire and restore, rename groups, each in the audit log (audit_settings, guard_role)', async () => {
  assert.deepEqual((await post(admin, '/admin/roles', { label: 'G', categoryId: 'filmmaker', department: '', aliases: '', portfolioSections: [] })).body.errors, ['Role names need 2 to 60 characters.']);
  assert.deepEqual((await post(admin, '/admin/roles', { label: '!!', categoryId: 'filmmaker', aliases: '', portfolioSections: [] })).body.errors, ['Use letters or numbers in the role name.']);
  assert.deepEqual((await post(admin, '/admin/roles', { label: 'Gaffer', categoryId: 'nope', aliases: '', portfolioSections: [] })).body.errors, ['Choose a category from the list.']);
  assert.deepEqual((await post(admin, '/admin/roles', { label: 'Gaffer', categoryId: 'filmmaker', department: 'nope', aliases: '', portfolioSections: [] })).body.errors, ['Choose a department from the list, or none.']);
  assert.deepEqual((await post(admin, '/admin/roles', { label: 'director', categoryId: 'filmmaker', aliases: '', portfolioSections: [] })).body.errors, ['There’s already a role with that name.']);
  const added = await post(admin, '/admin/roles', { label: 'Gaffer', categoryId: 'filmmaker', department: 'camera', aliases: ' lighting , , chief LX ', portfolioSections: ['reel'] });
  assert.deepEqual(added.body, { id: 'gaffer', label: 'Gaffer', category_id: 'filmmaker', department_id: 'camera', aliases: ['lighting', 'chief LX'], display_labels: [], portfolio_sections: ['reel'], active: true, custom: true });

  const edited = await post(admin, '/admin/roles/gaffer', { label: 'Chief Lighting Tech', categoryId: 'filmmaker', department: 'sound' });
  assert.equal(edited.body.label, 'Chief Lighting Tech');
  assert.equal(edited.body.id, 'gaffer', 'the id never changes, so holders keep it');
  assert.deepEqual((await post(admin, '/admin/roles/actor', { label: 'Actor', categoryId: 'filmmaker', department: '' })).body.errors, ['Each category needs at least one role on offer.']);
  assert.deepEqual((await post(admin, '/admin/roles/actor/retired', { retired: true })).body.errors, ['Each category needs at least one role on offer.']);
  assert.deepEqual((await post(admin, '/admin/roles/nope/retired', { retired: true })).body.errors, ['Role not found.']);
  assert.equal((await post(admin, '/admin/roles/gaffer/retired', { retired: true })).body, true);
  assert.equal((await post(admin, '/admin/roles/gaffer/retired', { retired: true })).body, true, 'again is fine and writes nothing');
  assert.equal((await post(admin, '/admin/roles/gaffer/retired', { retired: false })).body, true);

  assert.deepEqual((await post(admin, '/admin/role-groups/department/camera', { name: 'C' })).body.errors, ['Names need 2 to 40 characters.']);
  assert.deepEqual((await post(admin, '/admin/role-groups/category/nope', { name: 'Crew' })).body.errors, ['That category wasn\'t found.']);
  assert.equal((await post(admin, '/admin/role-groups/department/camera', { name: 'Camera & Lighting' })).body, true);
  assert.equal((await post(admin, '/admin/role-groups/category/actor', { name: 'Actor' })).body, true, 'the same name writes nothing');
  assert.equal((await w.db.prepare("select label from departments where id = 'camera'").first()).label, 'Camera & Lighting');

  const audit = await lines("select summary, detail from audit_log where area = 'role' order by id");
  assert.deepEqual(audit.map((a) => [a.summary, JSON.parse(a.detail)]), [
    ['Added the role Gaffer', {}],
    ['Changed the role Gaffer', 'Name: Gaffer → Chief Lighting Tech. Department: camera → sound. Members who hold it keep it.'],
    ['Retired the role Chief Lighting Tech', {}],
    ['Restored the role Chief Lighting Tech', {}],
    ['Renamed the department Camera', 'Camera → Camera & Lighting'],
  ]);
});

test('adding a member by email invite: checks, the profile, roles, tier, Spaces, invite, outbox email and audit line (invite-member, prepare_invited_member)', async () => {
  const form = { displayName: 'Cy Ward', email: 'Cy.Ward@Example.com', handle: '', location: 'Newark, NJ', roleIds: ['director', 'actor'], tier: 'filmmaker', spaceIds: [CREW, LOUNGE] };
  assert.deepEqual((await post(admin, '/admin/members', { ...form, email: 'not-an-email' })).body.errors, ['Add a valid email address.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, email: 'demo@people.invalid' })).body.errors, ['Add a valid email address.']);
  const many = await post(admin, '/admin/members', { ...form, displayName: ' ', handle: '@Bad Handle', roleIds: [], tier: 'gold', spaceIds: [LAB] });
  assert.deepEqual(many.body.errors, ['Add their name (up to 80 characters).', 'A handle is 3 to 30 letters, numbers, dashes or underscores.',
    'Choose a primary role, and up to two more.', 'Indie Film Lab can\'t be chosen here. Lab access only comes from an approved application.', 'Choose a tier.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, handle: 'admin' })).body.errors, ['That handle is taken.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, handle: 'benito' })).body.errors, ['That handle is taken.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, roleIds: ['actor', 'nope'] })).body.errors, ['One of those roles isn\'t on offer.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, roleIds: ['actor', 'actor'] })).body.errors, ['Each role can be chosen once.']);
  assert.deepEqual((await post(admin, '/admin/members', { ...form, spaceIds: [GONE] })).body.errors, ['One of those Spaces doesn\'t exist.']);
  const taken = await post(admin, '/admin/members', { ...form, email: 'ANAREYES@example.test' });
  assert.equal(taken.status, 409);
  assert.deepEqual(taken.body.errors, ['Someone already has an account with that email address.']);

  const r = await post(admin, '/admin/members', form);
  assert.equal(r.status, 200);
  const m = r.body.member;
  assert.equal(m.display_name, 'Cy Ward');
  assert.equal(m.handle, 'cyward', 'made from the name when left empty (handle_new_user)');
  assert.equal(m.location, 'Newark, NJ');
  assert.equal(m.tier, 'filmmaker');
  assert.deepEqual(m.profile_roles.map((x) => [x.role_id, x.rank]), [['director', 1], ['actor', 2]]);
  const row = await w.db.prepare('select email from profiles where id = ?1').bind(m.id).first();
  assert.equal(row.email, 'cy.ward@example.com');
  assert.deepEqual((await lines('select space_id from space_members where profile_id = ?1 order by space_id', m.id)).map((s) => s.space_id), [LOUNGE, CREW], 'the Lounge automatically, and the group');
  assert.equal((await w.db.prepare('select tier, granted_by from tier_grants where profile_id = ?1').bind(m.id).first()).granted_by, admin.id);
  assert.ok(await w.db.prepare('select 1 from account_settings where profile_id = ?1').bind(m.id).first());
  const invite = await w.db.prepare('select invited_by, expires_at, token_hash from member_invites where profile_id = ?1').bind(m.id).first();
  assert.equal(invite.invited_by, admin.id);
  assert.equal(invite.token_hash, null, 'no sign-in link is made: they sign in with an emailed code');
  const mail = await w.db.prepare("select template, data, status from email_outbox where profile_id = ?1").bind(m.id).first();
  assert.equal(mail.template, 'member_invite');
  assert.deepEqual(JSON.parse(mail.data), { firstName: 'Cy', inviterName: 'Joseph Admin', signInWith: 'email_code' });
  const audit = await lines("select area, summary, target_kind, target_id, after, detail from audit_log where actor_id = ?1 and area in ('member', 'billing') order by id desc limit 2", admin.id);
  audit.reverse();
  assert.deepEqual([audit[0].area, audit[0].summary, JSON.parse(audit[0].detail)], ['billing', 'Tier for Cy Ward is now filmmaker', 'Was community.']);
  assert.deepEqual([audit[1].summary, audit[1].target_kind, audit[1].target_id], ['Added Cy Ward and sent an email invite', 'member', m.id]);
  assert.deepEqual(JSON.parse(audit[1].after), { handle: 'cyward', tier: 'filmmaker', roles: ['director', 'actor'] });

  // The invited member signs in with an emailed code to that address, and lands on the profile made for them.
  const outbound = async (req) => (new URL(req.url).hostname === 'api.brevo.com' ? new Response('{}', { status: 201 }) : new Response('no', { status: 404 }));
  const w2 = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'k', BREVO_SENDER_EMAIL: 'hi@example.test' }, outbound });
  try {
    const admin2 = { token: 'tok-admin2' + 'b'.repeat(40) };
    const adminId = crypto.randomUUID();
    await w2.db.batch([
      w2.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'boss@example.test', 'Boss', 'boss', 'super_admin')").bind(adminId),
      w2.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(admin2.token), adminId, new Date(Date.now() + 86400e3).toISOString()),
      w2.db.prepare("insert into role_categories (id, label, sort_order) values ('actor', 'Actor', 1)"),
      w2.db.prepare("insert into roles (id, label, category_id) values ('actor', 'Actor', 'actor')"),
      w2.db.prepare("insert or replace into community_modules (id, enabled) values ('open_join', 0)"),
    ]);
    const added = await w2.call('/admin/members', { method: 'POST', token: admin2.token, body: { displayName: 'Dee', email: 'dee@example.test', handle: 'dee_cam', roleIds: ['actor'], tier: 'community', spaceIds: [] } });
    assert.equal(added.status, 200);
    assert.equal(added.body.member.handle, 'dee_cam');
    assert.equal((await w2.call('/auth/email/start', { method: 'POST', body: { email: 'dee@example.test' } })).body.result, 'sent');
    // Swap the stored code for one we know, as the auth tests do.
    const { keyedHash } = await import('../src/auth/crypto.js');
    await w2.db.prepare('update email_codes set code_hash = ?2 where email = ?1').bind('dee@example.test', await keyedHash('test-secret-that-is-long-enough-0123456789', 'code', 'dee@example.test', '123456')).run();
    const signedIn = await w2.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'dee@example.test', code: '123456' } });
    assert.equal(signedIn.body.result, 'ok', 'joining is closed, but the invited member can sign in');
    assert.equal(signedIn.body.isNew, false);
    const me = await w2.call('/me', { token: signedIn.body.token });
    assert.equal(me.body.me.id, added.body.member.id);
  } finally { await w2.mf.dispose(); }
});

test('changing a member’s sign-in email; a reset link is refused plainly, as there are no passwords (manage-sign-in, check_sign_in_change, note_sign_in_change)', async () => {
  const change = (who, id, body) => post(who, `/admin/members/${id}/sign-in`, body);
  assert.deepEqual((await change(admin, 'nope', { kind: 'email', email: 'x@example.com' })).body.errors, ['Profile not found.']);
  assert.deepEqual((await change(admin, ana.id, { kind: 'password' })).body.errors, ['Choose a new sign-in email or a reset link.']);
  assert.deepEqual((await change(admin, admin.id, { kind: 'email', email: 'me@example.com' })).body.errors, ['Change your own sign-in in Settings.']);
  assert.deepEqual((await change(admin, bot.id, { kind: 'email', email: 'bot@example.com' })).body.errors, ['Profile not found.']);
  assert.deepEqual((await change(admin, ana.id, { kind: 'reset_link' })).body.errors,
    ['Members sign in with a code we email them, so there’s no password to reset. To help someone sign in, change their sign-in email instead.']);
  assert.deepEqual((await change(admin, ana.id, { kind: 'email', email: 'nope' })).body.errors, ['Add a valid email address.']);
  assert.deepEqual((await change(admin, ana.id, { kind: 'email', email: 'AnaReyes@example.test' })).body.errors, ['That is already their sign-in email.']);
  const taken = await change(admin, ana.id, { kind: 'email', email: 'benito@example.test' });
  assert.equal(taken.status, 409);
  assert.deepEqual(taken.body.errors, ['Someone else already signs in with that email address.']);

  await w.db.prepare("insert into auth_identities (provider, subject, profile_id, email) values ('email', 'anareyes@example.test', ?1, 'anareyes@example.test'), ('google', 'g-123', ?1, 'anareyes@example.test')").bind(ana.id).run();
  assert.deepEqual((await change(admin, ana.id, { kind: 'email', email: ' Ana.New@Example.com ' })).body, { ok: true });
  assert.equal((await w.db.prepare('select email from profiles where id = ?1').bind(ana.id).first()).email, 'ana.new@example.com');
  assert.deepEqual((await lines('select provider from auth_identities where profile_id = ?1', ana.id)).map((i) => i.provider), [], 'the old address stops signing in; Google and Facebook are unlinked too');
  const line = await w.db.prepare("select summary, detail, target_kind, target_id, before, after from audit_log where summary like 'Changed Ana Reyes%'").first();
  assert.deepEqual([line.summary, JSON.parse(line.detail), line.target_kind, line.target_id], ["Changed Ana Reyes's sign-in email", 'Signed them out everywhere and unlinked Google and Facebook. No email was sent to the old address.', 'member', ana.id]);
  assert.deepEqual([JSON.parse(line.before), JSON.parse(line.after)], [{ email: 'anareyes@example.test' }, { email: 'ana.new@example.com' }]);
});

test('the audit log: newest first, with who did each, before and after, sign-in records left out (getAuditLog)', async () => {
  await w.db.prepare("insert into audit_log (actor_id, area, action, detail) values (?1, 'auth', 'sign_in', '{\"provider\":\"email\"}')").bind(ana.id).run();
  await w.db.prepare("update profiles set trashed_at = '2026-11-01' where id = ?1").bind(mod.id).run();
  await w.db.prepare("insert into audit_log (actor_id, area, action, detail, at, created_at, summary) values (?1, 'content', 'edit', '{}', '2099-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z', 'From a trashed moderator')").bind(mod.id).run();
  const log = (await get(admin, '/admin/audit')).body;
  assert.ok(log.length > 10);
  assert.ok(!log.some((r) => r.area === 'auth'), 'sign-in records aren’t Admin lines');
  assert.equal(log[0].summary, 'From a trashed moderator');
  assert.equal(log[0].actor, null, 'a hidden person comes back with no actor');
  const sorted = [...log].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
  assert.deepEqual(log.map((r) => r.id), sorted.map((r) => r.id));
  const changed = log.find((r) => r.summary === "Changed Ana Reyes's sign-in email");
  assert.deepEqual(changed.before, { email: 'anareyes@example.test' });
  assert.equal(changed.detail, 'Signed them out everywhere and unlinked Google and Facebook. No email was sent to the old address.');
  assert.equal(changed.actor.handle, 'joeadmin');
  assert.equal(changed.actor.platform_role, 'super_admin');
  assert.deepEqual(changed.actor.profile_roles, []);
  const plain = log.find((r) => r.summary === 'Turned on events');
  assert.equal(plain.detail, null);
  // Switch changes carry what they changed (Admin > Modules, Recently changed reads it).
  assert.deepEqual([plain.before, plain.after], [{ module: 'events', on: false }, { module: 'events', on: true }]);
  assert.equal(typeof plain.id, 'number');
});

test('who can use a module: any Super Admin saves the rule every check reads, with the audit line; everyone else is refused (super-admin sets module tiers)', async () => {
  const second = await person({ name: 'Second Admin', handle: 'secondadmin', role: 'super_admin' });
  const rule = { kind: 'min', tier: 'community', below: 'view' };
  assert.deepEqual((await post(admin, '/admin/module-access/talent', { rule })).body, rule);
  assert.deepEqual(JSON.parse((await w.db.prepare("select rule from module_access where module_id = 'talent'").first()).rule), rule);
  assert.deepEqual((await post(second, '/admin/module-access/talent', { rule: { kind: 'pick', tiers: ['studio', 'talent'], below: 'locked' } })).body,
    { kind: 'pick', tiers: ['talent', 'studio'], below: 'locked' }, 'a second Super Admin can change it too; tiers come back in order');
  const audit = await lines("select summary, detail from audit_log where summary = 'Changed who can use talent' order by id");
  assert.equal(audit.length, 2);
  assert.match(JSON.parse(audit[0].detail), /→ Everyone \(others can look\)$/);
  assert.match(JSON.parse(audit[1].detail), /Everyone → Collective\+ Talent, Studio$/);
  assert.equal((await post(second, '/admin/module-access/talent', { rule: { kind: 'pick', tiers: ['talent', 'studio'], below: 'locked' } })).status, 200);
  assert.equal((await lines("select 1 from audit_log where summary = 'Changed who can use talent'")).length, 2, 'saving the same rule writes nothing');

  assert.equal((await post(mod, '/admin/module-access/talent', { rule })).status, 403, 'a moderator');
  assert.equal((await post(ben, '/admin/module-access/talent', { rule })).status, 403, 'a member');
  assert.equal((await post(null, '/admin/module-access/talent', { rule })).status, 401, 'a visitor');
  assert.deepEqual((await post(admin, '/admin/module-access/lab_applications', { rule })).body.errors, ['Indie Film Lab is approval-only, so it has no tier setting.']);
  assert.deepEqual((await post(admin, '/admin/module-access/badges', { rule })).body.errors, ['Unknown module.']);
  for (const bad of [null, { kind: 'min', tier: 'gold', below: 'view' }, { kind: 'min', tier: 'talent', below: 'hidden' }, { kind: 'pick', tiers: 'talent', below: 'view' }]) {
    assert.deepEqual((await post(admin, '/admin/module-access/jobs', { rule: bad })).body.errors, ['Choose which tiers can use it.'], JSON.stringify(bad));
  }

  assert.deepEqual((await post(admin, '/admin/module-access/jobs', { rule: { kind: 'pick', tiers: [], below: 'locked' } })).body.errors, ['Choose which tiers can use it.'], 'Admins only is for Live alone');
  assert.deepEqual((await post(admin, '/admin/module-access/live', { rule: { kind: 'pick', tiers: [], below: 'locked' } })).body, { kind: 'pick', tiers: [], below: 'locked' });
  const read = await get(null, '/module-access');
  assert.equal(read.status, 200, 'the rules are public, as on Supabase');
  assert.deepEqual(read.body.find((r) => r.id === 'talent'), { id: 'talent', rule: { kind: 'pick', tiers: ['talent', 'studio'], below: 'locked' } });
});
