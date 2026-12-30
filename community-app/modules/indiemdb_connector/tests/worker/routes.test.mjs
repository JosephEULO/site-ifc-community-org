// The IndieMDb connector's sign-in routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const ORIGIN = 'https://indiemdb.example.test';
const KEY = 'test-indiemdb-key-that-is-long-enough-0123456789';
const STATE = 'state-abcdefgh1234';
const person = async ({ role = 'member' } = {}) => {
  const id = crypto.randomUUID();
  const handle = 'p' + id.slice(0, 8);
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, `${handle}@example.test`, 'Test Person', handle, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, handle, token };
};
const pkce = async () => {
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
  return { verifier, challenge };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const getCode = async (m, challenge, state = STATE) => {
  const r = await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body: { state, code_challenge: challenge } });
  return r.status === 200 ? new URL(r.body.redirect).searchParams.get('code') : r;
};
const redeem = (body, key = KEY) => w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body, headers: key ? { 'X-IndieMDb-Key': key } : {} });

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', INDIEMDB_ORIGIN: ORIGIN, INDIEMDB_CONNECT_KEY: KEY } }); });
after(() => w?.mf.dispose());

test('off: both routes answer 404 module_off, the team’s too while there is no row; and off under the IndieMDb site switch', async () => {
  const admin = await person({ role: 'super_admin' });
  const { challenge } = await pkce();
  for (const path of ['/m/indiemdb-connector/sign-in/code', '/m/indiemdb-connector/sign-in/redeem']) {
    const r = await w.call(path, { method: 'POST', token: admin.token, body: { state: STATE, code_challenge: challenge } });
    assert.deepEqual([r.status, r.body?.error], [404, 'module_off'], path);
  }
  await setSwitch('indiemdb_connector', true);
  await setSwitch('app_indiemdb', false);
  const m = await person();
  assert.equal((await getCode(m, challenge)).status, 404);
  await setSwitch('app_indiemdb', true);
  assert.equal(typeof (await getCode(m, challenge)), 'string');
});

test('a one-time code, traded once within five minutes by IndieMDb’s server with its key and the PKCE verifier', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  const { verifier, challenge } = await pkce();
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', body: { state: STATE, code_challenge: challenge } })).status, 401);
  const r = await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body: { state: STATE, code_challenge: challenge } });
  const back = new URL(r.body.redirect);
  assert.deepEqual([back.origin, back.pathname, back.searchParams.get('state')], [ORIGIN, '/auth/community/callback', STATE]);
  const code = back.searchParams.get('code');
  const stored = await w.db.prepare('select code_hash from indiemdb_connector_signin_codes where profile_id = ?1').bind(m.id).first();
  assert.notEqual(stored.code_hash, code, 'only the hash is stored');
  const got = await redeem({ code, code_verifier: verifier });
  assert.equal(got.status, 200);
  assert.equal(got.body.state, STATE);
  assert.deepEqual(Object.keys(got.body.member).sort(), ['avatar', 'display_name', 'handle', 'id']);
  assert.equal(got.body.member.id, m.id);
  assert.ok(!got.text.includes('@example.test'), 'no email');
  assert.equal((await redeem({ code, code_verifier: verifier })).status, 400, 'used once only');
});

test('the code alone is not enough: no key, a wrong key, or a wrong verifier fail, and a failed try uses the code up', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  const { verifier, challenge } = await pkce();
  const code = await getCode(m, challenge);
  assert.equal((await redeem({ code, code_verifier: verifier }, null)).status, 403);
  assert.equal((await redeem({ code, code_verifier: verifier }, KEY + 'x')).status, 403);
  const other = await pkce();
  assert.equal((await redeem({ code, code_verifier: other.verifier })).status, 400, 'someone else’s verifier');
  assert.equal((await redeem({ code, code_verifier: verifier })).status, 400, 'that try used the code up');
});

test('state and code_challenge are required, and well formed', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  const { challenge } = await pkce();
  for (const body of [{ code_challenge: challenge }, { state: STATE }, { state: 'short', code_challenge: challenge }, { state: STATE, code_challenge: 'plain-not-s256' }]) {
    assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body })).status, 400, JSON.stringify(body));
  }
});

test('an ended code fails, and a deleted account can’t trade its code', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  const p1 = await pkce();
  const code = await getCode(m, p1.challenge);
  await w.db.prepare('update indiemdb_connector_signin_codes set expires_at = ?2 where profile_id = ?1').bind(m.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await redeem({ code, code_verifier: p1.verifier })).status, 400);
  const d = await person();
  const p2 = await pkce();
  const code2 = await getCode(d, p2.challenge);
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(d.id, new Date().toISOString()).run();
  assert.equal((await redeem({ code: code2, code_verifier: p2.verifier })).status, 403);
});
