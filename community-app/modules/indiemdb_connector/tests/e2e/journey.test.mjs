// The IndieMDb connector end to end over HTTP: switched off, then on but not set up (no INDIEMDB_ORIGIN or key).
// (This repo has no browser test runner; the screen is covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('switched on without INDIEMDB_ORIGIN and INDIEMDB_CONNECT_KEY: sign-in says it isn’t set up', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, ?2, 'Journey Person', ?3)").bind(id, `j${id.slice(0, 6)}@example.test`, 'j' + id.slice(0, 8)).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  const body = { state: 'state-abcdefgh1234', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' };
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token, body })).status, 404, 'off first');
  await w.db.prepare("insert into community_modules (id, enabled) values ('indiemdb_connector', 1)").run();
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token, body })).status, 409);
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body: { code: 'x' } })).status, 409);
});
