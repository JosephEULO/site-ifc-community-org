// PLUS-001: the owner sets a kit module's member level in Admin › Modules (POST /admin/module-access/:id), the same way as
// the older modules. Setting a level never switches a kit module on (R-001), and the level saved is the one requireLevel
// then uses. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { kitModuleOn, kitRule, requireLevel } from '../src/entitlements.js';
import { START_PLANS } from '../src/modules/billing.js';

let w, env, admin, rosa, sam;
let n = 0;

async function person(name, handle, { role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tpl' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, tier),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, role, signedIn: true };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchRow = async (id) => (await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, kitSamples: true });
  env = { DB: w.db, KIT_SAMPLES: 'on' };
  admin = await person('Ines Admin', 'inesadmin', { role: 'super_admin' });
  rosa = await person('Rosa Vega', 'rosavega', { tier: 'filmmaker' });
  sam = await person('Sam Okafor', 'samokafor', { tier: 'storyteller' });
});
after(() => w?.mf.dispose());

test('setting a kit module’s level saves it and keeps the module switched off', async () => {
  assert.equal(await switchRow('example_hello'), undefined, 'no row yet');
  const rule = { kind: 'min', tier: 'filmmaker', below: 'locked' };
  const r = await post(admin, '/admin/module-access/example_hello', { rule });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, rule);
  assert.equal(await switchRow('example_hello'), 0, 'the row is made switched off');
  assert.equal(await kitModuleOn(env, 'example_hello'), false);
  assert.deepEqual(await kitRule(env, 'example_hello'), rule);
  const off = await requireLevel(env, rosa, 'example_hello');
  assert.deepEqual([off.status, (await off.json()).error], [404, 'module_off']);
  const audit = await w.db.prepare("select summary from audit_log where summary = 'Changed who can use example_hello'").first();
  assert.ok(audit, 'the change is in the Audit log');
});

test('once switched on, the owner’s level decides (not the module.json level)', async () => {
  await w.db.prepare("update community_modules set enabled = 1 where id = 'example_hello'").run();
  assert.equal(await requireLevel(env, rosa, 'example_hello'), null, 'Creator meets Creator and up');
  const r = await requireLevel(env, sam, 'example_hello');
  assert.equal(r.status, 403, 'Emerging no longer meets it, although module.json says Emerging and up');
  await w.db.prepare("update community_modules set enabled = 0 where id = 'example_hello'").run();
});

test('only Super Admins set levels; Admins only is still Live’s alone; unknown modules are refused', async () => {
  const s = await post(rosa, '/admin/module-access/example_hello', { rule: { kind: 'min', tier: 'community', below: 'locked' } });
  assert.equal(s.status, 403);
  const none = await post(admin, '/admin/module-access/example_hello', { rule: { kind: 'pick', tiers: [], below: 'locked' } });
  assert.equal(none.status, 400);
  const unknown = await post(admin, '/admin/module-access/not_a_module', { rule: { kind: 'min', tier: 'community', below: 'locked' } });
  assert.equal(unknown.status, 400);
});

test('without KIT_SAMPLES the sample takes no level setting', async () => {
  const plain = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    const id = crypto.randomUUID();
    const token = 'tplz' + 'c'.repeat(44);
    await plain.db.batch([
      plain.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'lia@example.test', 'Lia Admin', 'liaadmin', 'super_admin')").bind(id),
      plain.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
      plain.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const r = await plain.call('/admin/module-access/example_hello', { method: 'POST', token, body: { rule: { kind: 'min', tier: 'community', below: 'locked' } } });
    assert.equal(r.status, 400);
  } finally { await plain.mf.dispose(); }
});

test('the stored plans carry the owner’s list prices (Dec 19, 2026); nothing here charges', () => {
  assert.deepEqual(START_PLANS, [['storyteller', 999], ['talent', 1999], ['filmmaker', 2999], ['talent_creator', 3999], ['studio', 4999]]);
});
