// Location library end to end: two members through the real Worker over HTTP, the way the app makes the calls (Bearer
// session token). The pages themselves are covered by tests/ui.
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

test('Rosa shares her uncle’s diner, Sam finds it, saves it and opens it; Rosa archives it and it is gone for Sam', async () => {
  const rosa = await signIn('Rosa Vega', 'rosavega');
  const sam = await signIn('Sam Okafor', 'samokafor');
  assert.equal((await w.call('/m/location-library/places', { token: sam })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('location_library', 1)").run();

  const made = await w.call('/m/location-library/places', { method: 'POST', token: rosa, body: { name: 'Uncle Joe’s diner', kind: 'restaurant_bar', area: 'Elizabeth, NJ', features: ['parking'], permit_notes: 'None needed inside.' } });
  assert.equal(made.status, 201);
  const id = made.body.place.id;

  const found = await w.call('/m/location-library/places?q=diner', { token: sam });
  assert.deepEqual(found.body.places.map((p) => [p.name, p.owner.display_name]), [['Uncle Joe’s diner', 'Rosa Vega']]);
  assert.equal((await w.call(`/m/location-library/places/${id}/save`, { method: 'PUT', token: sam, body: { saved: true } })).status, 200);
  const open = await w.call(`/m/location-library/places/${id}`, { token: sam });
  assert.deepEqual([open.body.place.permit_notes, open.body.place.saved, open.body.place.owner.handle], ['None needed inside.', true, 'rosavega']);

  await w.call(`/m/location-library/places/${id}/archive`, { method: 'POST', token: rosa, body: { archived: true } });
  assert.equal((await w.call(`/m/location-library/places/${id}`, { token: sam })).status, 404);
  assert.deepEqual((await w.call('/m/location-library/places?view=saved', { token: sam })).body.places, []);
});
