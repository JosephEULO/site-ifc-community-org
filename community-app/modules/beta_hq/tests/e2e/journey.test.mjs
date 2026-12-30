// Pilot HQ end to end: a member's journey through the real Worker over HTTP, from switched off to reading their scorecard
// as they earn To test points. (This repo has no browser test runner; the screens are covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a visitor is asked to sign in once it is on', async () => {
  assert.equal((await w.call('/m/beta-hq/me')).status, 404);
  for (const id of ['beta_hq', 'beta_builder_scorecard']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(id).run();
  assert.equal((await w.call('/m/beta-hq/me')).status, 401);
});

test('a member finishes To test items and sees their points and step move', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'journey@example.test', 'Journey', 'journeyhq', 'member')").bind(id).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  for (const s of ['beta_points', 'beta_to_test']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  // No phase running today, so no multiplier: Desktop has ended (it still takes answers), the others haven't started.
  await w.db.prepare("update beta_phases set starts_on = case id when 'desktop' then '2020-01-01' else '2099-0' || position || '-01' end, ends_on = case id when 'desktop' then '2020-01-20' else '2099-0' || position || '-20' end").run();
  assert.equal((await w.call('/m/beta-hq/me', { token })).body.points, 0);
  const items = (await w.call('/m/beta-to-test/items?phase=desktop', { token })).body.items;
  for (const item of items.slice(0, 5)) {
    assert.equal((await w.call(`/m/beta-to-test/items/${item.id}/answer`, { method: 'PUT', token, body: { device: 'desktop', answer: 'works' } })).status, 200);
  }
  const me = (await w.call('/m/beta-hq/me', { token })).body;
  assert.equal(me.points, 20, 'five untested items: 4 each, within 20 a day');
  assert.equal(me.standing.step, 0);
  assert.equal(me.standing.to_next, 5);
});
