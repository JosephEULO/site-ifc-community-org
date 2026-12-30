// beta_leaderboard_cheers end to end: a member's whole journey through the real Worker over HTTP, from switched off to using it.
// (This repo has no browser test runner; the screens are covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a visitor is asked to sign in', async () => {
  assert.equal((await w.call('/m/beta-leaderboard-cheers/status')).status, 401);
});
