// example_hello's route in the real Worker (Miniflare), with every migration and the sample's own applied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community') => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
const PATH = '/m/example-hello/greeting';
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();

before(async () => { w = await startWorker({ kitSamples: true, bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('missing switch row: 404 module_off for everyone, the Super Admin too; once the row exists (off) the team gets through', async () => {
  const member = await session('member', 'studio');
  const r = await w.call(PATH, { token: member });
  assert.deepEqual([r.status, r.body.error], [404, 'module_off']);
  const admin = await session('super_admin');
  const early = await w.call(PATH, { token: admin });
  assert.deepEqual([early.status, early.body.error], [404, 'module_off']);
  await setSwitch('example_hello', false);
  assert.equal((await w.call(PATH, { token: admin })).status, 200);
  assert.equal((await w.call(PATH, { token: member })).status, 404);
});

test('on: Emerging and up get the greeting from the module’s own table; Community is refused; visitors sign in', async () => {
  await setSwitch('example_hello', true);
  const community = await session('member', 'community');
  const emerging = await session('member', 'storyteller');
  const r = await w.call(PATH, { token: community });
  assert.deepEqual([r.status, r.body.error], [403, 'level_needed']);
  const ok = await w.call(PATH, { token: emerging });
  assert.deepEqual([ok.status, ok.body], [200, { greeting: 'Hello from the module kit' }]);
  assert.equal((await w.call(PATH)).status, 401);
});

test('the owner’s level setting (module_access) wins over module.json’s', async () => {
  await setSwitch('example_hello', true);
  const emerging = await session('member', 'storyteller');
  await w.db.prepare("insert into module_access (module_id, rule) values ('example_hello', ?1) on conflict (module_id) do update set rule = excluded.rule")
    .bind(JSON.stringify({ kind: 'min', tier: 'studio', below: 'locked' })).run();
  assert.equal((await w.call(PATH, { token: emerging })).status, 403);
  await w.db.prepare("delete from module_access where module_id = 'example_hello'").run();
  assert.equal((await w.call(PATH, { token: emerging })).status, 200);
});
