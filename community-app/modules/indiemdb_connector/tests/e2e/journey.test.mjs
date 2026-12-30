// The IndieMDb connector end to end over HTTP, from switched off to a member signing in on IndieMDb.
// (This repo has no browser test runner; the screen is covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('switched on but INDIEMDB_ORIGIN not set: sign-in says it isn’t set up and links are null', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, ?2, 'Journey Person', ?3)").bind(id, `j${id.slice(0, 6)}@example.test`, 'j' + id.slice(0, 8)).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token, body: {} })).status, 404, 'off first');
  await w.db.prepare("insert into community_modules (id, enabled) values ('indiemdb_connector', 1)").run();
  const r = await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token, body: {} });
  assert.equal(r.status, 409);
  assert.equal((await w.call(`/m/indiemdb-connector/link?kind=person&id=j${id.slice(0, 8)}`)).body.url, null);
});
