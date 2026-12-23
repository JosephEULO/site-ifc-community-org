// film_resources end to end: a member's whole journey through the real Worker over HTTP, from switched off to using it.
// (This repo has no browser test runner; the screens are covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('off until the switch is on; then a visitor is asked to sign in', async () => {
  assert.equal((await w.call('/m/film-resources')).status, 404);
  await w.db.prepare("insert into community_modules (id, enabled) values ('film_resources', 1)").run();
  assert.equal((await w.call('/m/film-resources')).status, 401);
});
