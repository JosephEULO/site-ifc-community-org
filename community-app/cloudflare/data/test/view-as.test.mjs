// Super Admin "View as" a member level (Joey, Nov 28, 2026: view the site as each member level, "Yes, all five"). With the
// view_as switch on, a Super Admin's request that carries X-View-As: <tier> is answered as a plain member of that tier,
// and every change is refused. The switch starts off; anyone else's header changes nothing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  handle ??= 'va' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const as = (tier) => (tier ? { 'X-View-As': tier } : {});
const get = (who, path, tier) => w.call(path, { token: who?.token, headers: as(tier) });
const post = (who, path, body = {}, tier) => w.call(path, { method: 'POST', token: who?.token, body, headers: as(tier) });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const setRule = async (module, rule) => {
  await w.db.prepare('insert or ignore into community_modules (id, enabled) values (?1, 1)').bind(module).run();
  await w.db.prepare('insert or replace into module_access (module_id, rule) values (?1, ?2)').bind(module, JSON.stringify(rule)).run();
};
const call = { title: 'Lead for a short', roleName: 'Mara', description: 'A quiet drama shot over two weekends.', paid: true, pay: '$200/day',
  shootDates: 'March', location: 'Queens', remote: false, applyBy: null };

let admin; let fil; let ana; let callId;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadminva', role: 'super_admin' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilmva', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyesva' });
  callId = (await post(fil, '/casting-calls/save', { call: null, d: call })).body;
  assert.equal(typeof callId, 'string');
  // Casting calls live under Projects; lock Projects below Collective+ Emerging.
  await setRule('projects', { kind: 'min', tier: 'storyteller', below: 'locked' });
});
after(() => w?.mf.dispose());

test('the switch starts off, and then the header changes nothing', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'view_as'").first()).enabled, 0);
  assert.equal((await get(admin, '/casting-calls', 'community')).body.length, 1, 'still the Super Admin');
  assert.equal((await get(admin, '/me', 'community')).body.me.viewing_as, undefined);
});

test('on: the Super Admin reads as the chosen level, with no team rights', async () => {
  await setModule('view_as', true);
  assert.deepEqual((await get(admin, '/casting-calls', 'community')).body, [], 'a Community member is locked out of Projects');
  assert.equal((await get(admin, '/casting-calls', 'storyteller')).body.length, 1, 'a Collective+ Emerging member sees them');
  assert.equal((await get(admin, '/casting-calls', 'studio')).body.length, 1);
  assert.equal((await get(admin, '/me', 'talent')).body.me.viewing_as, 'talent');
  assert.equal((await get(admin, '/casting-calls')).body.length, 1, 'no header: the Super Admin as always');
  // Admin-only routes answer as they would for a member.
  assert.equal((await get(admin, '/admin/audit', 'studio')).status, 403);
});

test('on: every change is refused while viewing; reads that use POST still work', async () => {
  const r = await post(admin, '/admin/modules/view_as', { enabled: false }, 'filmmaker');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'viewing_as');
  assert.deepEqual(r.body.errors, ["You're viewing the site as a member. Exit View as to make changes."]);
  assert.equal((await post(admin, '/casting-calls/save', { call: null, d: call }, 'studio')).body.error, 'viewing_as');
  assert.equal((await post(admin, '/media/can-read', { bucket: 'pictures', path: 'x/y.webp' }, 'community')).status, 200);
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'view_as'").first()).enabled, 1, 'nothing changed');
});

test('on: anyone else\'s header and unknown levels change nothing', async () => {
  const r = await post(ana, '/casting-calls/save', { call: null, d: call }, 'studio');
  assert.notEqual(r.body?.error, 'viewing_as', 'a member is never put in View as');
  assert.deepEqual((await get(ana, '/casting-calls', 'studio')).body, [], 'a member can\'t raise their level with the header');
  assert.equal((await get(admin, '/casting-calls', 'platinum')).body.length, 1, 'an unknown level is ignored');
  await setModule('view_as', false);
});

// Fixes before view_as can be switched on (Joey, Nov 29: "Do it then"): names that load by id, and private files.
test('on: names that load by id answer while viewing, as the viewed member sees them', async () => {
  await setModule('view_as', true);
  const r = await post(admin, '/members/by-ids', { ids: [fil.id, ana.id] }, 'community');
  assert.equal(r.status, 200, 'not refused as a change');
  assert.deepEqual(r.body.map((m) => m.display_name).sort(), ['Ana Reyes', 'Fin Filmmaker']);
  assert.notEqual((await post(admin, '/invites/preview', { code: 'nope' }, 'community')).body?.error, 'viewing_as');
  assert.notEqual((await post(admin, '/onboarding/invite-preview', { code: 'nope' }, 'community')).body?.error, 'viewing_as');
  await setModule('view_as', false);
});

test('on: private files are checked as the viewed level, and uploads are refused', async () => {
  const RES = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert or ignore into resource_categories (id, label, sort_order) values ('budgets', 'Budgets', 4)"),
    w.db.prepare("insert into resources (id, title, category_id, current_version, min_tier) values (?1, 'Studio budget', 'budgets', 1, 'studio')").bind(RES),
    w.db.prepare("insert into resource_versions (resource_id, version, file_path, file_name) values (?1, 1, 'budgets/va-budget.xlsx', 'Budget.xlsx')").bind(RES),
  ]);
  const read = (tier) => post(admin, '/media/can-read', { bucket: 'resources', path: 'budgets/va-budget.xlsx' }, tier);
  const originals = (tier) => post(admin, '/media/can-read', { bucket: 'originals', path: `${fil.id}/x.jpg` }, tier);
  await setModule('view_as', true);
  assert.equal((await read()).body.allowed, true, 'no header: the Super Admin reads it');
  assert.equal((await read('community')).body.allowed, false, 'a Community member may not open a Studio file');
  assert.equal((await read('studio')).body.allowed, true, 'a Studio Member may');
  assert.equal((await originals()).body.allowed, true);
  assert.equal((await originals('studio')).body.allowed, false, 'originals are the Super Admin\'s alone');
  const up = await post(admin, '/media/can-upload', { path: `posts/${admin.id}/x.jpg` }, 'studio');
  assert.equal(up.status, 403);
  assert.equal(up.body.error, 'viewing_as');
  await setModule('view_as', false);
  assert.equal((await read('community')).body.allowed, true, 'switch off: the header changes nothing');
});

// Visitor (Joey, Nov 29: "add a view as a visitor to the view as list"): the site as a signed-out person sees it.
test('on: Visitor answers as a signed-out visitor, refuses changes, and keeps the session', async () => {
  await setModule('view_as', true);
  assert.equal((await get(admin, '/viewer', 'visitor')).body.profile, null, 'no profile: signed out');
  assert.equal((await get(admin, '/me', 'visitor')).status, 401, 'member-only reads ask to sign in');
  assert.deepEqual((await get(admin, '/casting-calls', 'visitor')).body, [], 'nothing members-only');
  const r = await post(admin, '/casting-calls/save', { call: null, d: call }, 'visitor');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'viewing_as');
  assert.deepEqual(r.body.errors, ["You're viewing the site as a visitor. Exit View as to make changes."]);
  assert.equal((await post(admin, '/members/by-ids', { ids: [fil.id] }, 'visitor')).status, 200, 'reads that use POST still work');
  assert.equal((await post(admin, '/media/can-read', { bucket: 'originals', path: `${fil.id}/x.jpg` }, 'visitor')).body.allowed, false);
  assert.equal((await post(admin, '/media/can-upload', { path: `posts/${admin.id}/x.jpg` }, 'visitor')).body.error, 'viewing_as');
  assert.equal((await get(admin, '/viewer')).body.profile.id, admin.id, 'the session is still there');
  assert.equal((await get(ana, '/viewer', 'visitor')).body.profile.id, ana.id, "a member's header changes nothing");
  await setModule('view_as', false);
  assert.equal((await get(admin, '/viewer', 'visitor')).body.profile.id, admin.id, 'switch off: the header changes nothing');
});
