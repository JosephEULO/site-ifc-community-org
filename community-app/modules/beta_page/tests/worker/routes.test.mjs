// The public pilot program page (beta_page) in the real Worker: off until switched on, then anyone (signed in or not) reads
// the phases, points and steps; nothing about any member.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('off until switched on, then open to guests', async () => {
  assert.equal((await w.call('/m/beta-page/info')).status, 404);
  await w.db.prepare("insert into community_modules (id, enabled) values ('beta_page', 1)").run();
  const r = await w.call('/m/beta-page/info');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.phases.map((p) => p.id), ['desktop', 'mobile', 'tablet', 'release_candidate']);
  assert.equal(r.body.phases[0].starts_on, '2027-01-01');
  assert.equal(r.body.founding_cutoff, '2027-01-01T05:00:00.000Z');
  assert.equal(r.body.points.bug_critical, 20);
  assert.deepEqual(r.body.steps.base, { founding: 12, pilot: 6 });
  assert.deepEqual(r.body.steps.caps, { founding: 18, pilot: 12 });
  assert.equal(r.body.to_test_daily_cap, 20);
});

test('it holds nothing about members', async () => {
  const text = JSON.stringify((await w.call('/m/beta-page/info')).body);
  assert.doesNotMatch(text, /profile|email|handle|display_name/);
});
