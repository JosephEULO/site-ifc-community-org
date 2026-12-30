// Resource booking end to end: two members through the real Worker over HTTP, the way the app makes the calls (Bearer session
// token). The pages themselves are covered by tests/ui.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

async function signIn(name, handle) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, 'member', 'community')").bind(id, `${handle}@example.test`, name, handle).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
}
const base = Math.ceil(Date.now() / 3600e3) * 3600e3;
const at = (h) => new Date(base + h * 3600e3).toISOString();

test('Rosa shares her edit suite, Sam books Saturday afternoon, Rosa accepts, and the time shows as taken', async () => {
  const rosa = await signIn('Rosa Vega', 'rosavega');
  const sam = await signIn('Sam Okafor', 'samokafor');
  assert.equal((await w.call('/m/resource-booking/resources', { token: sam })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('resource_booking', 1)").run();

  const res = (await w.call('/m/resource-booking/resources', { method: 'POST', token: rosa, body: { name: 'Rosa’s edit suite', kind: 'edit_suite', area: 'Elizabeth, NJ', min_notice_hours: 12, max_hours: 4 } })).body.resource;
  const found = await w.call('/m/resource-booking/resources?kind=edit_suite', { token: sam });
  assert.deepEqual(found.body.resources.map((r) => [r.name, r.owner.display_name]), [['Rosa’s edit suite', 'Rosa Vega']]);
  const req = await w.call(`/m/resource-booking/resources/${res.id}/requests`, { method: 'POST', token: sam, body: { starts_at: at(30), ends_at: at(33), purpose: 'Rough cut of my short' } });
  assert.equal(req.status, 201);
  assert.equal((await w.call(`/m/resource-booking/requests/${req.body.id}`, { method: 'PUT', token: rosa, body: { action: 'accept' } })).body.status, 'accepted');
  assert.deepEqual((await w.call(`/m/resource-booking/resources/${res.id}`, { token: sam })).body.taken, [{ starts_at: at(30), ends_at: at(33) }]);
  assert.deepEqual((await w.call('/m/resource-booking/requests/mine', { token: sam })).body.upcoming.map((b) => b.status), ['accepted']);
});
