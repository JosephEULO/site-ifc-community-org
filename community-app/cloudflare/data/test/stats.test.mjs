// Piece 11 on the data service: Community at a Glance (public.community_stats, private.location_place,
// private.demo_counts) and the Super Admin's full member list (listAllMembers through the profiles row rules).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { locationPlace } from '../src/modules/stats.js';

let w;
let n = 0;
async function person({ name, location = '', role = 'member', extra = {} }) {
  const id = crypto.randomUUID();
  const token = 'tok-st' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `st${n}@example.test`, name, `st${n}`, role, location),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const future = new Date(Date.now() + 7 * 86400e3).toISOString();
const past = new Date(Date.now() - 7 * 86400e3).toISOString();
let admin; let mod; let ana; let trashed;

before(async () => {
  w = await startWorker();
  admin = await person({ name: 'Zed Admin', location: 'Elizabeth, NJ', role: 'super_admin' });
  mod = await person({ name: 'Mo Mod', location: 'Brooklyn, NY', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', location: 'Toronto, Canada' });
  await person({ name: 'Bea', location: 'Austin, tx' });
  await person({ name: 'Cy', location: 'Somewhere' });
  await person({ name: 'Gone Person', location: 'Paris, France', extra: { deleted_at: '2026-10-01' } });
  trashed = await person({ name: 'Trashed Person', location: 'Rome, Italy', extra: { trashed_at: '2026-10-01' } });
  await person({ name: 'Guide Bot', location: 'Lagos, Nigeria', extra: { is_ai: 1 } });
  await person({ name: 'Demo Dana', location: 'Berlin, Germany', extra: { is_demo: 1, is_ai: 1 } });
  await w.db.prepare("insert into account_settings (profile_id, show_location) values (?1, 0)").bind(ana.id).run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(ana.id).run().catch(async () => {
    await w.db.batch([
      w.db.prepare("insert into role_categories (id, label, sort_order) values ('actor', 'Actor', 1)"),
      w.db.prepare("insert into roles (id, label, category_id) values ('actor', 'Actor', 'actor')"),
      w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(ana.id),
    ]);
  });
  const ev = (status, approval, starts, trashed = null, demo = 0) => w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, status, approval, created_by, trashed_at, is_demo)
    values (?1, 'E', 'screening', ?2, 'Online', 'S', ?3, ?4, ?5, ?6, ?7)`).bind(crypto.randomUUID(), starts, status, approval, admin.id, trashed, demo);
  await w.db.batch([ev('scheduled', 'approved', future), ev('scheduled', 'approved', past), ev('postponed', 'approved', future), ev('cancelled', 'approved', future),
    ev('scheduled', 'pending', future), ev('scheduled', 'approved', future, '2026-10-01'), ev('scheduled', 'approved', future, null, 1)]);
  const pr = (trashed = null, demo = 0) => w.db.prepare(`insert into projects (id, title, kind, stage, summary, owner_id, trashed_at, is_demo) values (?1, 'P', 'project', 'idea', 'S', ?2, ?3, ?4)`)
    .bind(crypto.randomUUID(), admin.id, trashed, demo);
  await w.db.batch([pr(), pr(), pr('2026-10-01'), pr(null, 1)]);
});
after(() => w?.mf.dispose());

test('location_place: the US state and the country from the last comma part', () => {
  assert.deepEqual(locationPlace('Elizabeth, NJ'), { state: 'NJ', country: 'US' });
  assert.deepEqual(locationPlace('Austin, tx '), { state: 'TX', country: 'US' });
  assert.deepEqual(locationPlace('Queens, New York, USA'), { state: null, country: 'US' });
  assert.deepEqual(locationPlace('Toronto, Canada'), { state: null, country: 'CANADA' });
  assert.deepEqual(locationPlace('Somewhere'), { state: null, country: null });
  assert.deepEqual(locationPlace('NY'), { state: 'NY', country: 'US' }, 'a bare state counts, as in Postgres');
  assert.deepEqual(locationPlace(null), { state: null, country: null });
});

test('community_stats for everyone: people (no deleted, trashed or AI accounts), projects, events, places and the threshold', async () => {
  const r = await w.call('/community/stats');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { members: 5, projects: 2, upcomingEvents: 1, events: 3, states: 3, countries: 2, statsMin: 50 });
  // Demo rows count only while Demo content is on and the Super Admin said they count.
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('demo_content', 1)").run();
  assert.equal((await w.call('/community/stats')).body.members, 5);
  await w.db.prepare('insert into demo_settings (id, count_in_stats) values (1, 1)').run();
  await w.db.prepare('insert into directory_settings (id, stats_min) values (1, 10)').run();
  assert.deepEqual((await w.call('/community/stats')).body, { members: 6, projects: 3, upcomingEvents: 2, events: 4, states: 3, countries: 3, statsMin: 10 });
  await w.db.prepare("update community_modules set enabled = 0 where id = 'demo_content'").run();
});

test('community_stats counts people who signed up on the website once each, never those with an account or archived', async () => {
  const was = (await w.call('/community/stats')).body;
  const add = (email, country, state, extra = {}) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, status, archived_at)
    values (?1, ?2, 'A', 'B', 'actor', ?3, ?4, 'C', ?5, ?6)`).bind(crypto.randomUUID(), email, country, state, extra.status ?? 'new', extra.archived ?? null);
  await w.db.batch([add('s1@example.test', 'US', 'New Jersey'), add('s2@example.test', 'US', 'Oregon'), add('s3@example.test', 'CA', null), add('s4@example.test', 'GB', null),
    add('st1@example.test', 'FR', null), add('s5@example.test', 'JP', null, { archived: '2026-12-01' }), add('s6@example.test', 'IT', null, { status: 'joined' })]);
  const now = (await w.call('/community/stats')).body;
  assert.deepEqual(now, { ...was, members: was.members + 4, states: was.states + 1, countries: was.countries + 1 }, 'Oregon and the United Kingdom are new; New Jersey and Canada already counted');
  await w.db.prepare('delete from onboarding_signups').run();
});

test('the Super Admin’s member list: everyone but trashed and hidden demo people, deleted accounts kept, A to Z, every location, roles', async () => {
  for (const who of [mod, ana]) assert.equal((await w.call('/admin/members', { token: who.token })).status, 403);
  assert.equal((await w.call('/admin/members')).status, 401);
  const r = await w.call('/admin/members', { token: admin.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map((p) => p.display_name), ['Ana Reyes', 'Bea', 'Cy', 'Gone Person', 'Guide Bot', 'Mo Mod', 'Zed Admin']);
  const a = r.body.find((p) => p.id === ana.id);
  assert.equal(a.location, 'Toronto, Canada', 'staff see a location its owner hid (profile_locations)');
  assert.deepEqual(a.profile_roles, [{ role_id: 'actor', rank: 1, display_label: null }]);
  assert.equal(a.is_ai, false);
  assert.equal(r.body.find((p) => p.display_name === 'Guide Bot').is_ai, true);
  assert.ok(r.body.find((p) => p.display_name === 'Gone Person').deleted_at);
  assert.ok(!r.body.some((p) => p.id === trashed.id));
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('demo_content', 1)").run();
  assert.ok((await w.call('/admin/members', { token: admin.token })).body.some((p) => p.display_name === 'Demo Dana'));
  await w.db.prepare("update community_modules set enabled = 0 where id = 'demo_content'").run();
});

test('Admin > Overview counts: members as Community at a Glance counts them, Spaces, pending Lab applications, Lab members', async () => {
  assert.equal((await w.call('/admin/summary')).status, 401);
  for (const who of [mod, ana]) assert.equal((await w.call('/admin/summary', { token: who.token })).status, 403);
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values ('sp-lab', 'lab-sum', 'Lab', 'application', 'lab')"),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values ('sp-grp', 'grp-sum', 'Group', 'public', 'group')"),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, trashed_at) values ('sp-old', 'old-sum', 'Old', 'public', 'group', '2026-10-01')"),
    w.db.prepare("insert into space_members (space_id, profile_id) values ('sp-lab', ?1), ('sp-lab', ?2), ('sp-grp', ?3)").bind(admin.id, ana.id, mod.id),
    w.db.prepare("insert into space_members (space_id, profile_id) values ('sp-lab', ?1)").bind(trashed.id),
    w.db.prepare("insert into lab_applications (profile_id, status, answers) values (?1, 'pending', '{}'), (?2, 'approved', '{}')").bind(mod.id, ana.id),
  ]);
  const glance = (await w.call('/community/stats')).body;
  const before = (await w.db.prepare('select count(*) as n from spaces where trashed_at is null').first()).n;
  const r = await w.call('/admin/summary', { token: admin.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { members: glance.members, spaces: before, pendingApplications: 1, labMembers: 2 });
});
