// R-001: the eight modules that were only hidden by the app now refuse on the data service while switched off (moduleGate.js).
// Per module: on by default (no switch row), off answers 404 module_off for reads and writes, back on answers again.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { GATED_MODULES } from '../src/moduleGate.js';

let w, member, moderator, superAdmin;
const session = async (role) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
const setSwitch = async (id, on) => {
  if (on === null) await w.db.prepare('delete from community_modules where id = ?1').bind(id).run();
  else await w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict(id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
};
const isOff = (r) => r.status === 404 && r.body?.error === 'module_off';

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  [member, moderator, superAdmin] = [await session('member'), await session('moderator'), await session('super_admin')];
});
after(() => w?.mf.dispose());

const post = '00000000-0000-4000-8000-000000000001';
/** A read and a write for each module, called by a plain member. */
const ROUTES = {
  casting: [['GET', '/casting-calls'], ['POST', '/casting-calls/save', {}]],
  jobs: [['GET', '/jobs'], ['POST', '/jobs/save', {}]],
  talent: [['GET', '/talent/access'], ['POST', '/talent/listing', {}]],
  polls: [['GET', `/posts/${post}/poll`], ['POST', `/posts/${post}/poll/vote`, {}]],
  discovery: [['GET', '/discovery'], ['POST', '/discovery', {}]],
  lounge_chat: [['GET', '/lounge'], ['POST', '/lounge', { body: 'hi' }]],
  resources: [['GET', '/resources'], ['POST', '/resources', {}]],
  front_site: [['PUT', '/admin/front-site-settings', {}, 'superAdmin']],
};
const tokenFor = (who) => ({ superAdmin, moderator, member })[who ?? 'member'];

test('every gated module has routes in this test', () => {
  assert.deepEqual(Object.keys(ROUTES).sort(), [...GATED_MODULES].sort());
});

for (const [id, routes] of Object.entries(ROUTES)) {
  test(`${id}: on by default, off refuses reads and writes with 404 module_off, back on answers`, async () => {
    const callAll = () => Promise.all(routes.map(([method, path, body, who]) => w.call(path, { method, body, token: tokenFor(who) })));
    await setSwitch(id, null);
    for (const r of await callAll()) assert.ok(!isOff(r), `${id} with no switch row: ${r.status} ${JSON.stringify(r.body)}`);
    await setSwitch(id, false);
    for (const r of await callAll()) assert.ok(isOff(r), `${id} off: ${r.status} ${JSON.stringify(r.body)}`);
    await setSwitch(id, true);
    for (const r of await callAll()) assert.ok(!isOff(r), `${id} back on: ${r.status} ${JSON.stringify(r.body)}`);
    await setSwitch(id, null);
  });
}

test('off: the team still gets through (moderator and Super Admin), a member does not', async () => {
  await setSwitch('resources', false);
  assert.ok(isOff(await w.call('/resources', { token: member })));
  assert.ok(isOff(await w.call('/resources')), 'a visitor too');
  assert.ok(!isOff(await w.call('/resources', { token: moderator })));
  assert.ok(!isOff(await w.call('/resources', { token: superAdmin })));
  await setSwitch('resources', null);
});

test('front_site off: the public front site still reads its settings', async () => {
  await setSwitch('front_site', false);
  assert.equal((await w.call('/front-site-settings')).status, 200);
  await setSwitch('front_site', null);
});

test("polls off: a post's kind and title (/posts/:id/extra) are still read", async () => {
  await setSwitch('polls', false);
  assert.ok(!isOff(await w.call(`/posts/${post}/extra`, { token: member })));
  await setSwitch('polls', null);
});

test('shared listing routes stay open while either board is on', async () => {
  await setSwitch('casting', false);
  assert.ok(!isOff(await w.call('/saved-listings', { token: member })), 'jobs still on');
  await setSwitch('jobs', false);
  assert.ok(isOff(await w.call('/saved-listings', { token: member })), 'both off');
  assert.ok(isOff(await w.call('/my-postings', { token: member })));
  await setSwitch('casting', null);
  assert.ok(!isOff(await w.call('/saved-listings', { token: member })), 'casting back on');
  await setSwitch('jobs', null);
});
