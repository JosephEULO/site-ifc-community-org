// self_tape_upload end to end over HTTP in the real Worker: a visitor is asked to sign in, and the whole module is closed (404) until its
// switch row exists and is on, for members and the Super Admin alike. The full journeys are in tests/worker/routes.test.mjs;
// the screens are covered by tests/ui (this repo has no browser test runner).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('closed until switched on; a visitor is asked to sign in once it is on', async () => {
  assert.equal((await w.call('/m/self-tape-upload/mine')).status, 404, 'no switch row: closed for everyone');
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('casting', 1), ('self_tape_upload', 1)").run();
  assert.equal((await w.call('/m/self-tape-upload/mine')).status, 401);
});
