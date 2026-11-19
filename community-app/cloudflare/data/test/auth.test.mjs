// Sign-in: emailed codes and Google, every limit, and the session rules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const sent = [];          // emails Brevo would have sent
let googleClaims = null;  // what the fake Google token endpoint puts in the ID token
let googleTokenCalls = [];
let w;

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ip = (n) => ({ 'cf-connecting-ip': '203.0.113.' + n });

before(async () => {
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test',
      GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fake', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
      EMAIL_CODES_PER_DAY: '60',
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      if (u.hostname === 'oauth2.googleapis.com') {
        googleTokenCalls.push(Object.fromEntries(new URLSearchParams(await req.text())));
        return Response.json({ id_token: 'x.' + b64url(googleClaims) + '.sig', access_token: 'a' });
      }
      return new Response('blocked in tests', { status: 599 });
    },
  });
});
after(() => w?.mf.dispose());

const codeFor = (email) => {
  const m = [...sent].reverse().find((e) => e.to[0].email === email);
  return m && /(\d{6})/.exec(m.subject)[1];
};

test('emailed code: sends, signs in, makes the account once, and the code works only once', async () => {
  const r = await w.call('/auth/email/start', { method: 'POST', body: { email: 'Ana@Example.test' }, headers: ip(1) });
  assert.deepEqual(r.body, { result: 'sent' });
  const code = codeFor('ana@example.test');
  assert.match(code, /^\d{6}$/);
  assert.ok(!JSON.stringify(sent.at(-1)).includes('http'), 'the email has no links');
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'ana@example.test', code }, headers: ip(1) });
  assert.equal(v.body.result, 'ok');
  assert.equal(v.body.isNew, true);
  const me = await w.call('/me', { token: v.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.me.platform_role, 'member');
  // Used once only.
  const again = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'ana@example.test', code }, headers: ip(1) });
  assert.equal(again.body.result, 'expired');
  // A second sign-in reaches the same account.
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'ana@example.test' }, headers: ip(1) });
  const v2 = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'ana@example.test', code: codeFor('ana@example.test') }, headers: ip(1) });
  assert.equal(v2.body.isNew, false);
  assert.equal((await w.db.prepare("select count(*) as n from profiles where email = 'ana@example.test'").first()).n, 1);
  // Nothing secret is stored as given.
  const stored = await w.db.prepare("select code_hash from email_codes where email = 'ana@example.test'").all();
  for (const r of stored.results) assert.equal(r.code_hash.length, 64);
  const sessions = await w.db.prepare('select token_hash from sessions').all();
  assert.ok(sessions.results.every((s) => s.token_hash !== v.body.token));
});

test('emailed code: 5 wrong tries end the code; a newer code replaces the older one', async () => {
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'bo@example.test' }, headers: ip(2) });
  const first = codeFor('bo@example.test');
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'bo@example.test' }, headers: ip(2) });
  const second = codeFor('bo@example.test');
  if (first !== second) {
    const old = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'bo@example.test', code: first }, headers: ip(2) });
    assert.notEqual(old.body.result, 'ok', 'the older code no longer works');
  }
  const wrong = second === '000000' ? '000001' : '000000';
  let last;
  for (let i = 0; i < 5; i++) last = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'bo@example.test', code: wrong }, headers: ip(2) });
  assert.ok(['wrong_code', 'expired'].includes(last.body.result));
  const right = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'bo@example.test', code: second }, headers: ip(2) });
  assert.equal(right.body.result, 'expired', 'after 5 wrong tries even the right code is refused');
});

test('emailed code: 5 an hour per address, 10 per connection, and the daily cap', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'cy@example.test' }, headers: ip(3) })).body.result, 'sent');
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'cy@example.test' }, headers: ip(4) })).body.result, 'slow_down');
  let r;
  for (let i = 0; i < 11; i++) r = await w.call('/auth/email/start', { method: 'POST', body: { email: `d${i}@example.test` }, headers: ip(5) });
  assert.equal(r.body.result, 'slow_down');
  // Daily cap (60 in this test): fill it, then a fresh address on a fresh connection gets "busy".
  const today = (await w.db.prepare('select count(*) as n from email_codes').first()).n;
  const now = new Date().toISOString();
  for (let i = today; i < 60; i++) await w.db.prepare("insert into email_codes (email, code_hash, expires_at, created_at) values ('fill@example.test', 'x', ?1, ?1)").bind(now).run();
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'late@example.test' }, headers: ip(6) })).body.result, 'busy');
  await w.db.prepare("delete from email_codes where email = 'fill@example.test'").run();
});

test('emailed code: bad input and missing setup are refused plainly', async () => {
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'nope' }, headers: ip(7) })).status, 400);
  assert.equal((await w.call('/auth/email/verify', { method: 'POST', body: { email: 'a@example.test', code: '12' }, headers: ip(7) })).status, 400);
});

test('Google: state, PKCE and nonce; a verified Google email links to the same member', async () => {
  const start = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback'), { headers: ip(8) });
  assert.equal(start.status, 302);
  const g = new URL(start.headers.get('location'));
  assert.equal(g.hostname, 'accounts.google.com');
  assert.equal(g.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(g.searchParams.get('scope'), 'openid email profile');
  const state = g.searchParams.get('state'), nonce = g.searchParams.get('nonce');

  googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
    nonce, sub: 'g-1', email: 'ana@example.test', email_verified: true, name: 'Ana Diaz' };
  const cb = await w.call(`/auth/google/callback?state=${state}&code=abc`);
  assert.equal(cb.status, 302);
  const back = new URL(cb.headers.get('location'));
  assert.equal(back.origin + back.pathname, 'https://ifc-staging.pages.dev/auth/callback');
  const handoff = new URLSearchParams(back.hash.slice(1)).get('ifc_handoff');
  assert.ok(handoff && !cb.headers.get('location').includes('token'), 'no session token in the address');
  assert.ok(googleTokenCalls.at(-1).code_verifier, 'PKCE verifier sent to Google');

  const ex = await w.call('/auth/exchange', { method: 'POST', body: { code: handoff } });
  assert.equal(ex.body.result, 'ok');
  assert.equal(ex.body.isNew, false, 'same member as the emailed-code sign-in');
  assert.equal((await w.call('/auth/exchange', { method: 'POST', body: { code: handoff } })).body.result, 'expired', 'hand-off works once');
  // The state is single use.
  assert.equal((await w.call(`/auth/google/callback?state=${state}&code=abc`)).status, 400);
});

test('Google: refused for unverified email, wrong audience, wrong nonce, and redirects off our sites', async () => {
  const bad = { email_verified: false };
  for (const change of [bad, { aud: 'someone-else' }, { nonce: 'wrong' }, { iss: 'https://evil.example' }]) {
    const s = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback'), { headers: ip(9) });
    const g = new URL(s.headers.get('location'));
    googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
      nonce: g.searchParams.get('nonce'), sub: 'g-x', email: 'x@example.test', email_verified: true, ...change };
    const cb = await w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`);
    assert.match(cb.headers.get('location'), /ifc_error=google_unverified/, JSON.stringify(change));
  }
  assert.equal((await w.db.prepare("select count(*) as n from profiles where email = 'x@example.test'").first()).n, 0);
  assert.equal((await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://evil.example/steal'))).status, 400);
});

test('join switch off: existing members still sign in, new addresses are refused', async () => {
  await w.db.prepare("update community_modules set enabled = 0 where id = 'open_join'").run();
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'new@example.test' }, headers: ip(10) });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'new@example.test', code: codeFor('new@example.test') }, headers: ip(10) });
  assert.equal(v.status, 403);
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'ana@example.test' }, headers: ip(10) });
  const ok = await w.call('/auth/email/verify', { method: 'POST', body: { email: 'ana@example.test', code: codeFor('ana@example.test') }, headers: ip(10) });
  assert.equal(ok.body.result, 'ok');
  await w.db.prepare("update community_modules set enabled = 1 where id = 'open_join'").run();
});

test('sign out ends that session; sign out everywhere ends them all', async () => {
  const signIn = async () => {
    await w.call('/auth/email/start', { method: 'POST', body: { email: 'eve@example.test' }, headers: ip(11) });
    return (await w.call('/auth/email/verify', { method: 'POST', body: { email: 'eve@example.test', code: codeFor('eve@example.test') }, headers: ip(11) })).body.token;
  };
  const a = await signIn(), b = await signIn();
  assert.equal((await w.call('/auth/sign-out', { method: 'POST', token: a })).status, 200);
  assert.equal((await w.call('/me', { token: a })).status, 401);
  assert.equal((await w.call('/me', { token: b })).status, 200);
  assert.equal((await w.call('/auth/sign-out-everywhere', { method: 'POST', token: b })).status, 200);
  assert.equal((await w.call('/me', { token: b })).status, 401);
});

test('without the sign-in secret, sign-in says it is not set up', async () => {
  const bare = await startWorker();
  const r = await bare.call('/auth/email/start', { method: 'POST', body: { email: 'a@example.test' } });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'sign_in_not_set_up');
  await bare.mf.dispose();
});

test('dev sign-in test page: only while SIGNIN_TEST_PAGE is on', async () => {
  assert.equal((await w.call('/auth/try')).status, 404);
  const on = await startWorker({ bindings: { SIGNIN_TEST_PAGE: 'on' } });
  const r = await on.call('/auth/try');
  assert.equal(r.status, 200);
  assert.match(r.text, /Sign-in test \(dev\)/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  await on.mf.dispose();
});
