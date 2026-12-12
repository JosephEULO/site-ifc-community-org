// Audit M3: sessions roll forward 30 days at a time, but no session lives past SESSION_MAX_DAYS (default 30) from when it
// was made, however often it was renewed. An ended session (idle, or past that age) answers "session_expired" on a route
// that needs sign-in, so the app can send the member to sign in again; public routes still answer as for a visitor.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex, sessionMaxDays, sessionHardEnd, DEFAULT_SESSION_MAX_DAYS } from '../src/actor.js';
import { memberFor } from '../src/presence.js';

const DAY = 86400e3;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const ahead = (days) => new Date(Date.now() + days * DAY).toISOString();

let w; let w7; let n = 0;
async function person(on, { createdDaysAgo = 0, expiresInDays = 20 } = {}) {
  const id = crypto.randomUUID();
  const token = 'sma' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  await on.db.batch([
    on.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `sma${n}@example.test`, 'Sam Age', 'sma' + n, 'member', 'community', ''),
    on.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at, created_at) values (?1, ?2, ?3, ?4)').bind(await sha256Hex(token), id, ahead(expiresInDays), ago(createdDaysAgo)),
  ]);
  return { id, token, hash: await sha256Hex(token) };
}
const session = (on, p) => on.db.prepare('select expires_at, created_at from sessions where token_hash = ?1').bind(p.hash).first();

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  w7 = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', SESSION_MAX_DAYS: '7' } });
});
after(async () => { await w?.mf.dispose(); await w7?.mf.dispose(); });

test('sessionMaxDays: 30 by default; a positive number when set; junk falls back to 30', () => {
  assert.equal(DEFAULT_SESSION_MAX_DAYS, 30);
  assert.equal(sessionMaxDays({}), 30);
  assert.equal(sessionMaxDays({ SESSION_MAX_DAYS: '7' }), 7);
  for (const bad of ['', '0', '-3', 'abc', undefined]) assert.equal(sessionMaxDays({ SESSION_MAX_DAYS: bad }), 30, String(bad));
  assert.equal(sessionHardEnd({ SESSION_MAX_DAYS: '1' }, '2026-01-01T00:00:00.000Z'), '2026-01-02T00:00:00.000Z');
});

test('a fresh session works and is not touched', async () => {
  const p = await person(w);
  const before_ = await session(w, p);
  const r = await w.call('/me', { token: p.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.me.id, p.id);
  assert.deepEqual(await session(w, p), before_);
});

test('a session older than the maximum is refused even though it was renewed (expires_at still ahead)', async () => {
  const p = await person(w, { createdDaysAgo: 31, expiresInDays: 25 });
  const r = await w.call('/me', { token: p.token });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'session_expired');
  assert.match(r.body.errors[0], /Sign in again/);
  assert.equal(await session(w, p), null, 'the ended session is removed');
  // Its token is then simply unknown: a plain sign-in request.
  assert.equal((await w.call('/me', { token: p.token })).body.error, 'sign_in_needed');
});

test('an ended session still reads public routes as a visitor', async () => {
  const p = await person(w, { createdDaysAgo: 40 });
  const r = await w.call('/health', { token: p.token });
  assert.equal(r.status, 200);
});

test('an idle session past expires_at also says session_expired', async () => {
  const p = await person(w, { createdDaysAgo: 3, expiresInDays: -1 });
  const r = await w.call('/me', { token: p.token });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'session_expired');
});

test('no token at all is still sign_in_needed', async () => {
  assert.equal((await w.call('/me')).body.error, 'sign_in_needed');
});

test('the rolling renewal never moves expires_at past created_at + SESSION_MAX_DAYS', async () => {
  // Made 20 days ago, 5 days left: a renewal would give now + 30 days, but the cap is created + 30 = 10 days from now.
  const p = await person(w, { createdDaysAgo: 20, expiresInDays: 5 });
  assert.equal((await w.call('/me', { token: p.token })).status, 200);
  const s = await session(w, p);
  assert.equal(s.expires_at, sessionHardEnd({}, s.created_at));
  assert.ok(Date.parse(s.expires_at) - Date.now() < 10.1 * DAY);
});

test('SESSION_MAX_DAYS is read from the environment', async () => {
  const young = await person(w7, { createdDaysAgo: 6 });
  const old = await person(w7, { createdDaysAgo: 8 });
  assert.equal((await w7.call('/me', { token: young.token })).status, 200);
  assert.equal((await w7.call('/me', { token: old.token })).body.error, 'session_expired');
});

test('presence refuses a session past the maximum', async () => {
  const env = { DB: w.db };
  const ok = await person(w, { createdDaysAgo: 2 });
  const old = await person(w, { createdDaysAgo: 45, expiresInDays: 10 });
  assert.equal(await memberFor(env, ok.token), ok.id);
  assert.equal(await memberFor(env, old.token), null);
});
