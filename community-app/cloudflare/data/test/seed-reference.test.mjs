// A fresh D1 (migrations 0001 to 0007, no data move) plus tools/seed-reference: the module rows Supabase seeded, so the app
// and the data service read every switch the same way, and the reference rows (roles, the Lounge, the Lab) a fresh dev
// database needs. Also: the data move still loads, every count matching, on top of 0007's rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, splitSql } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { schema, translateRow, loadOrder, buildFiles, compareCounts } from '../tools/move-data/lib.mjs';
import { seedStatements, seedSql, checkSql, freshProblems, ROLES, DEPARTMENTS, ROLE_CATEGORIES, MODULE_ACCESS, SEEDED_TABLES } from '../tools/seed-reference/reference.mjs';

const DAY = 86400e3;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const SECRET = 'test-secret-that-is-long-enough-0123456789';

// The app's list (community-app src/core/api/adminStore.ts MODULES_OFF_BY_DEFAULT; demo_content is off on Supabase too).
const APP_OFF_BY_DEFAULT = new Set(['fiscal_sponsorship', 'member_score', 'badges', 'onboarding', 'turnstile', 'posthog', 'realtime_video',
  'web_analytics', 'newsletter', 'push_notifications', 'demo_content']);
// Every switch Supabase's migrations seed, with the value a fresh install ends with.
const SUPABASE_MODULES = {
  lab_applications: 1, members: 1, events: 1, projects: 1, talent: 1, messages: 1, discovery: 1, polls: 1, resources: 1, lounge_chat: 1,
  casting: 1, jobs: 1, rough_cuts: 1, screening: 1, live: 1, fiscal_sponsorship: 0, demo_content: 0, distributor_report_card: 1, member_perks: 1,
  challenges: 1, connections: 1, turnstile: 0, posthog: 0, realtime_video: 0, web_analytics: 0, newsletter: 0, push_notifications: 0,
  newsletter_signup: 1, languages: 1, member_projects: 1, member_location: 1, member_score: 0, onboarding: 0, badges: 0, front_site: 1,
};

let n = 0;
async function person(w, { name = 'Test Person', role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'srf' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const handle = 'sr' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token, handle };
}
const seed = (w) => w.db.batch(seedStatements().map((s) => w.db.prepare(s)));

test('0007: every switch Supabase seeds has its row, with the fresh-install value, and agrees with the app', async () => {
  const w = await startWorker();
  try {
    const rows = Object.fromEntries((await w.db.prepare('select id, enabled from community_modules').all()).results.map((r) => [r.id, r.enabled]));
    for (const [id, on] of Object.entries(SUPABASE_MODULES)) assert.equal(rows[id], on, id);
    for (const [id, on] of Object.entries(SUPABASE_MODULES)) assert.equal(on === 0, APP_OFF_BY_DEFAULT.has(id), `${id}: the app's default and the row agree`);
    assert.equal(rows.open_join, 1, 'the Worker-only switch from 0004 stays');
    const pub = (await w.call('/modules')).body;
    assert.equal(pub.find((m) => m.id === 'challenges').enabled, true);
    assert.equal(pub.find((m) => m.id === 'demo_content').enabled, false);
  } finally { await w.mf.dispose(); }
});

test('fresh database: a member lists the challenge the Super Admin made, with no switch touched', async () => {
  const w = await startWorker({ bindings: { AUTH_SECRET: SECRET } });
  try {
    await seed(w);
    const admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
    const ana = await person(w, { name: 'Ana Reyes' });
    const made = await w.call('/challenges', { method: 'POST', token: admin.token, body: {
      title: 'One Location, One Light', kind: 'monthly', summary: 'A complete short with a single location and light.', brief: 'Pick one location.',
      rules: '', prize: '', kickoffAt: at(-DAY), productionStartsAt: at(-DAY), productionEndsAt: at(20 * DAY), deadlineAt: at(21 * DAY),
      screeningAt: at(28 * DAY), kickoffLocation: 'The Lounge', screeningLocation: 'Brooklyn, NY', published: true } });
    assert.equal(made.status, 200, made.text);
    const listed = await w.call('/challenges', { token: ana.token });
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.map((c) => c.title), ['One Location, One Light']);
  } finally { await w.mf.dispose(); }
});

test('fresh database: the Super Admin settings read returns every role, the Lounge and the Lab with their switches', async () => {
  const w = await startWorker({ bindings: { AUTH_SECRET: SECRET } });
  try {
    await seed(w);
    const admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
    const s = await w.call('/admin/settings', { token: admin.token });
    assert.equal(s.status, 200, s.text);
    assert.equal(s.body.roles.length, 58);
    assert.equal(s.body.roles.length, ROLES.length);
    assert.deepEqual(s.body.roles.find((r) => r.id === 'actor'), {
      id: 'actor', label: 'Actor', category_id: 'actor', department_id: null, aliases: ['performer', 'actress'], display_labels: ['Actor', 'Actress'],
      portfolio_sections: ['headshots', 'acting-reel', 'acting-credits', 'special-skills'], active: true, custom: false });
    // Later Supabase migrations, followed: the DoP split, Above-the-Line roles, the Hair & Makeup and Wardrobe departments.
    const role = (id) => s.body.roles.find((r) => r.id === id);
    assert.deepEqual([role('cinematographer').label, role('cinematographer').aliases], ['Cinematographer', ['cinematography']]);
    assert.deepEqual([role('dop').label, role('dop').department_id], ['DoP', 'camera']);
    assert.ok(role('showrunner') && role('development'));
    assert.deepEqual(['costume-designer', 'wardrobe', 'makeup-artist', 'sfx-makeup', 'props'].map((id) => role(id).department_id),
      ['wardrobe', 'wardrobe', 'hair-makeup', 'hair-makeup', 'art']);
    const dept = await w.db.prepare("select label from departments where id = 'art'").first();
    assert.equal(dept.label, 'Art Department');
    assert.equal((await w.db.prepare('select count(*) as n from departments').first()).n, DEPARTMENTS.length);
    assert.equal((await w.db.prepare('select count(*) as n from role_categories').first()).n, ROLE_CATEGORIES.length);
    const kinds = Object.fromEntries(s.body.spaces.map((x) => [x.kind, x]));
    assert.deepEqual([kinds.lounge.slug, kinds.lounge.name, kinds.lounge.visibility], ['lounge', 'Lounge', 'public']);
    assert.deepEqual([kinds.lab.slug, kinds.lab.name, kinds.lab.visibility], ['lab', 'Indie Film Lab', 'application']);
    const mods = (await w.db.prepare('select module_id from space_modules where space_id = ?1 and enabled = 1 order by module_id').bind(kinds.lounge.id).all()).results;
    assert.deepEqual(mods.map((m) => m.module_id), ['activity', 'events', 'members_list']);
    const tier = await w.db.prepare("select rule from module_access where module_id = 'projects'").first();
    assert.deepEqual(JSON.parse(tier.rule), { kind: 'min', tier: 'storyteller', below: 'view' });
    assert.equal((await w.db.prepare('select count(*) as n from module_access').first()).n, MODULE_ACCESS.length);
  } finally { await w.mf.dispose(); }
});

test('fresh database: the Lounge exists, a new account joins it on sign-up, and a member can join it', async () => {
  const sent = [];
  const w = await startWorker({
    bindings: { AUTH_SECRET: SECRET, BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test' },
    outbound: async (req) => {
      if (new URL(req.url).hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{}', { status: 201 }); }
      return new Response('blocked', { status: 599 });
    },
  });
  try {
    await seed(w);
    const lounge = (await w.call('/spaces/by-slug/lounge')).body;
    assert.equal(lounge.kind, 'lounge');
    assert.equal(lounge.name, 'Lounge');

    await w.call('/auth/email/start', { method: 'POST', body: { email: 'newcomer@example.test' } });
    const code = /(\d{6})/.exec(sent.at(-1).subject)[1];
    const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'newcomer@example.test', code } });
    assert.equal(v.body.result, 'ok');
    assert.equal(v.body.isNew, true);
    const me = (await w.call('/me', { token: v.body.token })).body.me;
    const joined = await w.db.prepare('select 1 as y from space_members where space_id = ?1 and profile_id = ?2').bind(lounge.id, me.id).first();
    assert.ok(joined, 'a new account is in the Lounge (private.handle_new_user)');

    const ana = await person(w, { name: 'Ana Reyes' });
    const r = await w.call(`/spaces/${lounge.id}/join`, { method: 'POST', token: ana.token });
    assert.equal(r.status, 200, r.text);
    assert.ok(await w.db.prepare('select 1 as y from space_members where space_id = ?1 and profile_id = ?2').bind(lounge.id, ana.id).first());
    const left = await w.call(`/spaces/${lounge.id}/leave`, { method: 'POST', token: ana.token });
    assert.deepEqual(left.body?.errors, ['Everyone in the Collective is part of the Lounge.']);
    const lab = (await w.call('/spaces/by-slug/lab')).body;
    assert.deepEqual((await w.call(`/spaces/${lab.id}/join`, { method: 'POST', token: ana.token })).body?.errors, ['This Space is invite only.']);
  } finally { await w.mf.dispose(); }
});

test('the seed: only on a fresh database, the file form is the same, and the move refuses a seeded one', async () => {
  const w = await startWorker();
  try {
    const before = await w.db.prepare(checkSql()).first();
    assert.deepEqual(freshProblems(before), []);
    // As `wrangler d1 execute --file` runs it: the one file, split the way the migrations are.
    await w.db.batch(splitSql(seedSql()).map((s) => w.db.prepare(s)));
    const after = await w.db.prepare(checkSql()).first();
    assert.equal(after.roles, 58);
    assert.equal(after.spaces, 2);
    assert.equal(after.space_modules, 6);
    assert.ok(freshProblems(after).some((p) => p.startsWith('roles already has 58')));
    for (const t of SEEDED_TABLES) assert.ok(after[t] > 0, t);
    // A second load would clash, and the move's plain inserts would too (which is why load-remote now refuses).
    await assert.rejects(seed(w));
    await w.db.prepare("insert into profiles (id, email, display_name, handle) values ('11111111-1111-4111-8111-111111111111', 'a@example.test', 'A', 'aa')").run();
    const withMember = await w.db.prepare(checkSql()).first();
    assert.ok(freshProblems(withMember).some((p) => p.includes('member account')));
    assert.ok(!freshProblems(withMember, { allowMembers: true }).some((p) => p.includes('member account')));
  } finally { await w.mf.dispose(); }
});

test('the move on top of 0007: Supabase\'s switches replace the seeded ones, the tiers that hang off them load, and counts match', async () => {
  const w = await startWorker();
  try {
    const tableOf = (name) => schema.tables.find((t) => t.name === name);
    // As a Supabase export gives them: an admin switched Challenges off and Badges on, plus a switch D1 does not seed.
    const modules = Object.entries(SUPABASE_MODULES).map(([id, on]) => ({ id, enabled: id === 'challenges' ? false : id === 'badges' ? true : on === 1,
      updated_at: '2026-11-18T10:00:00+00:00' }));
    modules.push({ id: 'supabase_only', enabled: true, updated_at: '2026-11-18T10:00:00+00:00' });
    const access = MODULE_ACCESS.map((m) => ({ module_id: m.module_id, rule: m.rule }));
    const export_ = new Map([
      ['community_modules', modules.map((r) => translateRow(tableOf('community_modules'), r, { emails: new Map() }))],
      ['module_access', access.map((r) => translateRow(tableOf('module_access'), r, { emails: new Map() }))],
    ]);
    for (const f of buildFiles(loadOrder(), export_)) await w.db.batch(f.split('\n').filter((l) => l.trim()).map((s) => w.db.prepare(s)));
    const counts = {};
    for (const name of export_.keys()) counts[name] = (await w.db.prepare(`select count(*) as n from "${name}"`).first()).n;
    const result = compareCounts({ community_modules: modules.length, module_access: access.length }, counts);
    assert.equal(result.ok, true, JSON.stringify(result.rows));
    assert.equal(counts.module_access, access.length, 'no tier row was lost to the replaced switches');
    const on = async (id) => (await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled;
    assert.equal(await on('challenges'), 0);
    assert.equal(await on('badges'), 1);
    assert.equal(await on('supabase_only'), 1);
    assert.equal(await on('open_join'), 1, 'the Worker-only switch stays');
    assert.equal((await w.db.prepare("select updated_at from community_modules where id = 'challenges'").first()).updated_at, '2026-11-18T10:00:00.000Z');
  } finally { await w.mf.dispose(); }
});
