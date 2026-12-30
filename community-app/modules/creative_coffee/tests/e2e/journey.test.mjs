// Creative Coffee end to end: two members and the Super Admin through the real Worker over HTTP, the way the app makes the
// calls (Bearer session token). The page itself is covered by tests/ui.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

async function signIn(name, handle, role = 'member') {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, 'community')").bind(id, `${handle}@example.test`, name, handle, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
}

test('Rosa and Sam join, the Super Admin starts a round, they see each other, meet and say so', async () => {
  const rosa = await signIn('Rosa Vega', 'rosavega');
  const sam = await signIn('Sam Okafor', 'samokafor');
  const boss = await signIn('Joey', 'joey', 'super_admin');
  assert.equal((await w.call('/m/creative-coffee/me', { token: rosa })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('creative_coffee', 1)").run();

  await w.call('/m/creative-coffee/me', { method: 'PUT', token: rosa, body: { how: 'in_person', area: 'Elizabeth, NJ', about: 'Writing horror' } });
  await w.call('/m/creative-coffee/me', { method: 'PUT', token: sam, body: { how: 'either', about: 'Cinematography' } });
  const round = await w.call('/m/creative-coffee/rounds', { method: 'POST', token: boss, body: {} });
  assert.deepEqual([round.status, round.body.groups], [201, 1]);
  const rosaView = (await w.call('/m/creative-coffee/me', { token: rosa })).body;
  assert.deepEqual(rosaView.pair.partners.map((p) => [p.display_name, p.about]), [['Sam Okafor', 'Cinematography']]);
  const samView = (await w.call('/m/creative-coffee/me', { token: sam })).body;
  assert.deepEqual(samView.pair.partners.map((p) => [p.display_name, p.area]), [['Rosa Vega', 'Elizabeth, NJ']]);
  await w.call(`/m/creative-coffee/pairs/${samView.pair.id}/mark`, { method: 'PUT', token: sam, body: { mark: 'met' } });
  assert.equal((await w.call('/m/creative-coffee/admin', { token: boss })).body.rounds[0].met, 1);
});
