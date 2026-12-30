// Gear exchange end to end: two members through the real Worker over HTTP, the way the app makes the calls (Bearer session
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
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('Rosa lends her shotgun mic to Sam for a weekend shoot and marks it returned', async () => {
  const rosa = await signIn('Rosa Vega', 'rosavega');
  const sam = await signIn('Sam Okafor', 'samokafor');
  assert.equal((await w.call('/m/gear-exchange/items', { token: sam })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('gear_exchange', 1)").run();

  const item = (await w.call('/m/gear-exchange/items', { method: 'POST', token: rosa, body: { title: 'Rode NTG3 shotgun mic', category: 'audio', offer: 'lend', condition: 'like_new', area: 'Elizabeth, NJ' } })).body.item;
  const found = await w.call('/m/gear-exchange/items?category=audio', { token: sam });
  assert.deepEqual(found.body.items.map((i) => [i.title, i.owner.display_name]), [['Rode NTG3 shotgun mic', 'Rosa Vega']]);
  const req = await w.call(`/m/gear-exchange/items/${item.id}/requests`, { method: 'POST', token: sam, body: { message: 'Weekend shoot', wanted_from: day(2), wanted_to: day(4) } });
  assert.equal(req.status, 201);
  assert.equal((await w.call(`/m/gear-exchange/requests/${req.body.id}`, { method: 'PUT', token: rosa, body: { action: 'accept' } })).body.item_status, 'lent');
  assert.deepEqual((await w.call('/m/gear-exchange/requests/mine', { token: sam })).body.requests.map((r) => r.status), ['accepted']);
  assert.equal((await w.call(`/m/gear-exchange/requests/${req.body.id}`, { method: 'PUT', token: rosa, body: { action: 'returned' } })).body.item_status, 'available');
});
