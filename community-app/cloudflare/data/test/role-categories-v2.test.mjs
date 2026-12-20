// ROLES-002 (migrations/0067_role_categories_v2.sql, src/roleCategoriesV2.js): the switch role_categories_v2 starts off
// and a missing row reads off; the migration adds no role rows (a fresh database stays fresh for the seed and the data
// move); turning the switch on adds the five categories and their 20 roles with unique ids; and while it is off nothing
// changes: the new roles can't be newly chosen and the website bridge leaves them out. On, they can be chosen and
// the website card's new ids (and its older "emerging") map to them. Made-up people only; no real member data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { ROLE_CATEGORIES_V2, bridgeRoleLabels, roleCategoriesV2On } from '../src/roleCategoriesV2.js';
import { roleLabel } from '../src/modules/frontSiteSync.js';
import { seedStatements, checkSql, freshProblems } from '../tools/seed-reference/reference.mjs';

const NEW_ROLES = {
  'film-lover': ['film-fan', 'festival-goer', 'critic', 'podcaster', 'film-club-host'],
  sponsor: ['sponsor', 'brand-partner', 'investor'],
  supporter: ['donor', 'venue-owner', 'volunteer'],
  industry: ['agent-manager', 'distributor', 'festival-programmer', 'publicist', 'sales-agent'],
  learning: ['student', 'film-teacher', 'mentor', 'aspiring-filmmaker'],
};
// The website sign-up card's values for the new groups (site-ifc-landing-org sections/profile-card.html), each the id
// of a community role. Casting Director is the existing community role, not a new one.
const WEBSITE_IDS = [...Object.values(NEW_ROLES).flat(), 'casting-director'];

let w; let n = 0; let ana; let boss;
async function person({ name, handle, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'rc' + String(++n).padStart(4, '0') + 'v'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const env = () => ({ DB: w.db });
const setSwitch = (on) => post(boss, '/admin/modules/role_categories_v2', { on });
const chooseRoles = (who, ...ids) => post(who, '/onboarding/step', { step: 'roles', data: { roles: ids.map((roleId, i) => ({ roleId, rank: i + 1 })) } });
const heldRoles = async (who) => (await w.db.prepare('select role_id from profile_roles where profile_id = ?1 order by rank').bind(who.id).all()).results.map((r) => r.role_id);

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://community.example' } });
  // The reference rows a fresh database gets (tools/seed-reference): the roles from before, Casting Director among them.
  await w.db.batch(seedStatements().map((q) => w.db.prepare(q)));
  ana = await person({ name: 'Ana Testa', handle: 'rcana' });
  boss = await person({ name: 'Sam Admin', handle: 'rcboss', role: 'super_admin' });
});
after(() => w?.mf.dispose());

test('the switch is seeded off, is in SEEDED_OFF, and a missing row reads off', async () => {
  assert.ok(SEEDED_OFF.has('role_categories_v2'));
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'role_categories_v2'").first())?.enabled, 0);
  assert.equal(await roleCategoriesV2On(env()), false);
  await w.db.prepare("delete from community_modules where id = 'role_categories_v2'").run();
  assert.equal(await roleCategoriesV2On(env()), false, 'no row: off');
  const sw = await w.call('/modules', { token: ana.token });
  assert.equal(sw.status, 200);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('role_categories_v2', 0)").run();
});

test('the migration adds no role rows: a fresh database stays fresh for tools/seed-reference and the data move', async () => {
  const f = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    assert.deepEqual(freshProblems(await f.db.prepare(checkSql()).first()), []);
    assert.equal((await f.db.prepare("select enabled from community_modules where id = 'role_categories_v2'").first())?.enabled, 0);
  } finally { await f.mf.dispose(); }
});

test('off, before it was ever on: the new roles don’t exist yet, so they can’t be chosen', async () => {
  const r = await chooseRoles(ana, 'film-fan');
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.errors, ['Unknown role: film-fan']);
});

test('turning the switch on adds the five categories and their 20 roles, every id unique, in the right category; off keeps them', async () => {
  assert.equal((await setSwitch(true)).status, 200);
  const cats = (await w.db.prepare('select id from role_categories').all()).results.map((r) => r.id);
  for (const c of ROLE_CATEGORIES_V2) assert.ok(cats.includes(c), c);
  assert.equal(new Set(cats).size, cats.length, 'category ids are unique');
  const roles = (await w.db.prepare('select id, category_id, active, custom from roles').all()).results;
  assert.equal(new Set(roles.map((r) => r.id)).size, roles.length, 'role ids are unique');
  for (const [cat, ids] of Object.entries(NEW_ROLES)) {
    for (const id of ids) {
      const r = roles.find((x) => x.id === id);
      assert.ok(r, id);
      assert.deepEqual([r.category_id, r.active, r.custom], [cat, 1, 0], id);
    }
  }
  assert.equal(Object.values(NEW_ROLES).flat().length, 20);
  // Casting Director stays one role, under Filmmaker's Directing, not a second one in Industry.
  assert.equal(roles.filter((r) => r.id === 'casting-director').length, 1);
  assert.notEqual(roles.find((r) => r.id === 'casting-director')?.category_id, 'industry');
  // On again, then off: no second copy, and the rows stay (members who chose one keep it).
  assert.equal((await setSwitch(true)).status, 200);
  assert.equal((await setSwitch(false)).status, 200);
  assert.equal((await w.db.prepare("select count(*) as n from roles where category_id in ('film-lover','sponsor','supporter','industry','learning')").first()).n, 20);
});

test('off: the new roles can’t be newly chosen; the roles from before still can', async () => {
  const r = await chooseRoles(ana, 'film-fan');
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.deepEqual(r.body.errors, ['Film Fan is no longer offered as a new choice.']);
  const ok = await chooseRoles(ana, 'casting-director');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(await heldRoles(ana), ['casting-director']);
});

test('off: no role is added to or moved into a new category', async () => {
  const add = await post(boss, '/admin/roles', { label: 'Superfan', categoryId: 'film-lover' });
  assert.equal(add.status, 400);
  assert.deepEqual(add.body.errors, ['Choose a category from the list.']);
  const move = await post(boss, '/admin/roles/casting-director', { label: 'Casting Director', categoryId: 'industry' });
  assert.equal(move.status, 400);
  assert.equal((await w.db.prepare("select category_id from roles where id = 'casting-director'").first()).category_id !== 'industry', true);
});

test('off: the website bridge leaves the new roles out (copied exactly as before)', async () => {
  const labels = await bridgeRoleLabels(env());
  for (const id of Object.values(NEW_ROLES).flat()) assert.equal(labels.has(id), false, id);
  assert.equal(labels.get('casting-director'), 'Casting Director');
  assert.equal(labels.has('emerging'), false);
  // As before the switch: a website id that isn't a role is title-cased.
  assert.equal(roleLabel('emerging', labels), 'Emerging');
  assert.equal(roleLabel('film-fan', labels), 'Film Fan');
});

test('on: the new roles can be chosen, and a member keeps them after it is turned off again', async () => {
  assert.equal((await setSwitch(true)).status, 200);
  assert.equal(await roleCategoriesV2On(env()), true);
  const r = await chooseRoles(ana, 'film-fan', 'sponsor', 'student');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await heldRoles(ana), ['film-fan', 'sponsor', 'student']);
  assert.equal((await setSwitch(false)).status, 200);
  const keep = await chooseRoles(ana, 'student', 'film-fan');
  assert.equal(keep.status, 200, 'roles a member already holds stay allowed');
  assert.equal((await chooseRoles(ana, 'student', 'mentor')).status, 400, 'a new one is not');
});

test('on: every website id maps to a real community role name, and "emerging" maps to Student', async () => {
  assert.equal((await setSwitch(true)).status, 200);
  const labels = await bridgeRoleLabels(env());
  const real = new Map((await w.db.prepare('select id, label from roles').all()).results.map((r) => [r.id, r.label]));
  for (const id of WEBSITE_IDS) {
    assert.ok(real.has(id), `${id} is a community role`);
    assert.equal(roleLabel(id, labels), real.get(id), id);
  }
  assert.equal(roleLabel('emerging', labels), 'Student');
  assert.equal((await post(boss, '/admin/roles', { label: 'Superfan', categoryId: 'film-lover' })).status, 200);
  assert.equal((await setSwitch(false)).status, 200);
});

test('before the migration (no switch row, no new roles): nothing answers 500 and everything is as before', async () => {
  const v2 = Object.values(NEW_ROLES).flat();
  await w.db.batch([
    w.db.prepare("delete from community_modules where id = 'role_categories_v2'"),
    w.db.prepare(`delete from profile_roles where role_id in (${v2.map(() => '?').join(',')})`).bind(...v2),
    w.db.prepare("delete from roles where custom = 1 and category_id = 'film-lover'"),
    w.db.prepare(`delete from roles where id in (${v2.map(() => '?').join(',')})`).bind(...v2),
    w.db.prepare(`delete from role_categories where id in (${ROLE_CATEGORIES_V2.map(() => '?').join(',')})`).bind(...ROLE_CATEGORIES_V2),
  ]);
  assert.equal(await roleCategoriesV2On(env()), false);
  const labels = await bridgeRoleLabels(env());
  assert.equal(labels.get('casting-director'), 'Casting Director');
  assert.equal((await chooseRoles(ana, 'casting-director')).status, 200);
  const unknown = await chooseRoles(ana, 'film-fan');
  assert.equal(unknown.status, 400);
  assert.deepEqual(unknown.body.errors, ['Unknown role: film-fan']);
  assert.equal((await w.call('/modules', { token: ana.token })).status, 200);
  assert.equal((await post(boss, '/admin/roles', { label: 'Superfan', categoryId: 'film-lover' })).status, 400);
});
