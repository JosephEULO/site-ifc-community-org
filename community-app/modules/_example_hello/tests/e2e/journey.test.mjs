// example_hello end to end: one member's whole journey through the real Worker over HTTP, the way the app makes the
// calls (Bearer session token). This repo has no browser test runner (no Playwright); the page itself is covered by
// tests/ui. A test-only sample: KIT_SAMPLES is on only here.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ kitSamples: true, bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a member signs in, finds it off, is let in once it is on and their level is raised, and reads the greeting', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, 'rosa.vega@example.test', 'Rosa Vega', 'rosavega', 'member', 'community')").bind(id).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();

  const me = await w.call('/me', { token });
  assert.equal(me.body.me.display_name, 'Rosa Vega');
  assert.equal((await w.call('/m/example-hello/greeting', { token })).status, 404, 'switched off to start');

  await w.db.prepare("insert into community_modules (id, enabled) values ('example_hello', 1)").run();
  assert.equal((await w.call('/m/example-hello/greeting', { token })).status, 403, 'Community is below Emerging');

  await w.db.prepare("update profiles set tier = 'storyteller' where id = ?1").bind(id).run();
  const r = await w.call('/m/example-hello/greeting', { token });
  assert.deepEqual([r.status, r.body.greeting], [200, 'Hello from the module kit']);

  await w.db.prepare("update community_modules set enabled = 0 where id = 'example_hello'").run();
  assert.equal((await w.call('/m/example-hello/greeting', { token })).status, 404, 'off again');
});
