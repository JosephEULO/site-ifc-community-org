// Sign-in: emailed codes and Google, every limit, and the session rules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const sent = [];          // emails Brevo would have sent
let googleClaims = null;  // what the fake Google token endpoint puts in the ID token
let googleTokenCalls = [];
let fbMe = null;          // what the fake Facebook /me answers
let fbPerms = { data: [{ permission: 'email', status: 'granted' }, { permission: 'public_profile', status: 'granted' }] };
const fbCalls = [];
let w;

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ip = (n) => ({ 'cf-connecting-ip': '203.0.113.' + n });
// The browser cookie /start sets (login CSRF guard), sent back as a browser would at /callback.
const cookieOf = (res) => ({ Cookie: res.headers.get('set-cookie').split(';')[0] });

before(async () => {
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test',
      GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fake', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
      EMAIL_CODES_PER_DAY: '60', FACEBOOK_APP_ID: 'fb-app-1', FACEBOOK_APP_SECRET: 'fb-secret',
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      if (u.hostname === 'oauth2.googleapis.com') {
        googleTokenCalls.push(Object.fromEntries(new URLSearchParams(await req.text())));
        return Response.json({ id_token: 'x.' + b64url(googleClaims) + '.sig', access_token: 'a' });
      }
      if (u.hostname === 'graph.facebook.com') {
        fbCalls.push(u);
        if (u.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fb-token', token_type: 'bearer' });
        if (u.pathname.endsWith('/me/permissions')) return Response.json(fbPerms);
        if (u.pathname.endsWith('/me')) return Response.json(fbMe);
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
  // No links at all (EM-SIG-001 kept this): no anchor or href, no address in the text; the only addresses in the HTML are
  // the signature area's pictures, on the website's own email folder.
  const mail = sent.at(-1);
  assert.ok(!/<a\b|href=/i.test(mail.htmlContent) && !mail.textContent.includes('http'), 'the email has no links');
  assert.ok((mail.htmlContent.match(/https?:\/\/[^"'\s)]+/g) ?? []).every((u) => u.startsWith('https://www.theindiefilmcollective.org/assets/email/')), 'only the signature pictures');
  assert.ok(mail.htmlContent.includes('Lights. Camera. <em style="color:#fcc01a">Community.</em>') && mail.textContent.includes('Lights. Camera. Community.'), 'the sign-up email signature area');
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'ana@example.test', code }, headers: ip(1) });
  assert.equal(v.body.result, 'ok');
  assert.equal(v.body.isNew, true);
  const me = await w.call('/me', { token: v.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.me.platform_role, 'member');
  // Used once only.
  const again = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'ana@example.test', code }, headers: ip(1) });
  assert.equal(again.body.result, 'expired');
  // A second sign-in reaches the same account.
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'ana@example.test' }, headers: ip(1) });
  const v2 = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'ana@example.test', code: codeFor('ana@example.test') }, headers: ip(1) });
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
    const old = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'bo@example.test', code: first }, headers: ip(2) });
    assert.notEqual(old.body.result, 'ok', 'the older code no longer works');
  }
  const wrong = second === '000000' ? '000001' : '000000';
  let last;
  for (let i = 0; i < 5; i++) last = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'bo@example.test', code: wrong }, headers: ip(2) });
  assert.ok(['wrong_code', 'expired'].includes(last.body.result));
  const right = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'bo@example.test', code: second }, headers: ip(2) });
  assert.equal(right.body.result, 'expired', 'after 5 wrong tries even the right code is refused');
});

test('emailed code: 5 an hour per address, 10 per connection, and the daily cap', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'cy@example.test' }, headers: ip(3) })).body.result, 'sent');
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'cy@example.test' }, headers: ip(4) })).body.result, 'slow_down');
  let r;
  for (let i = 0; i < 11; i++) r = await w.call('/auth/email/start', { method: 'POST', body: { email: `d${i}@example.test` }, headers: ip(5) });
  assert.equal(r.body.result, 'slow_down');
  // Daily cap (60 in this test, codes to addresses that aren't members' yet): fill it, then a fresh address on a fresh
  // connection gets "busy".
  const now = new Date().toISOString();
  for (let i = 0; i < 60; i++) await w.db.prepare("insert into email_codes (email, code_hash, expires_at, created_at) values ('fill@example.test', 'x', ?1, ?1)").bind(now).run();
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'late@example.test' }, headers: ip(6) })).body.result, 'busy');
  await w.db.prepare("delete from email_codes where email = 'fill@example.test'").run();
});

test('emailed code: bad input and missing setup are refused plainly', async () => {
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'nope' }, headers: ip(7) })).status, 400);
  assert.equal((await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'a@example.test', code: '12' }, headers: ip(7) })).status, 400);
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
  const cb = await w.call(`/auth/google/callback?state=${state}&code=abc`, { headers: cookieOf(start) });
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
  assert.equal((await w.call(`/auth/google/callback?state=${state}&code=abc`, { headers: cookieOf(start) })).status, 400);
});

test('Google: refused for unverified email, wrong audience, wrong nonce, and redirects off our sites', async () => {
  const bad = { email_verified: false };
  for (const change of [bad, { aud: 'someone-else' }, { nonce: 'wrong' }, { iss: 'https://evil.example' }]) {
    const s = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback?join=1'), { headers: ip(9) });
    const g = new URL(s.headers.get('location'));
    googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
      nonce: g.searchParams.get('nonce'), sub: 'g-x', email: 'x@example.test', email_verified: true, ...change };
    const cb = await w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`, { headers: cookieOf(s) });
    assert.match(cb.headers.get('location'), /ifc_error=google_unverified/, JSON.stringify(change));
  }
  assert.equal((await w.db.prepare("select count(*) as n from profiles where email = 'x@example.test'").first()).n, 0);
  assert.equal((await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://evil.example/steal'))).status, 400);
});

test('join switch off: existing members still sign in, new addresses are refused', async () => {
  await w.db.prepare("update community_modules set enabled = 0 where id = 'open_join'").run();
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'new@example.test' }, headers: ip(10) });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'new@example.test', code: codeFor('new@example.test') }, headers: ip(10) });
  assert.equal(v.status, 403);
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'ana@example.test' }, headers: ip(10) });
  const ok = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'ana@example.test', code: codeFor('ana@example.test') }, headers: ip(10) });
  assert.equal(ok.body.result, 'ok');
  await w.db.prepare("update community_modules set enabled = 1 where id = 'open_join'").run();
});

test('sign out ends that session; sign out everywhere ends them all', async () => {
  const signIn = async () => {
    await w.call('/auth/email/start', { method: 'POST', body: { email: 'eve@example.test' }, headers: ip(11) });
    return (await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'eve@example.test', code: codeFor('eve@example.test') }, headers: ip(11) })).body.token;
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


async function facebookRound(me, redirect = 'https://ifc-staging.pages.dev/auth/callback?join=1') {
  const s = await w.call('/auth/facebook/start?redirect_to=' + encodeURIComponent(redirect), { headers: ip(20) });
  assert.equal(s.status, 302);
  const f = new URL(s.headers.get('location'));
  fbMe = me;
  const cb = await w.call(`/auth/facebook/callback?state=${f.searchParams.get('state')}&code=fbcode`, { headers: cookieOf(s) });
  return { f, cb, s, frag: new URLSearchParams(new URL(cb.headers.get('location') || 'https://x/').hash.slice(1)) };
}

test('Facebook: dialog with state and PKCE, same member for the same email, handoff once', async () => {
  const { f, cb, frag, s } = await facebookRound({ id: 'fb-1', name: 'Ana D', email: 'ana@example.test' });
  assert.equal(f.hostname, 'www.facebook.com');
  assert.equal(f.pathname, '/dialog/oauth');
  assert.equal(f.searchParams.get('scope'), 'email,public_profile');
  assert.equal(f.searchParams.get('auth_type'), 'rerequest');
  assert.equal(f.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(f.searchParams.get('redirect_uri'), 'https://data.local/auth/facebook/callback');
  assert.equal(cb.status, 302);
  const tokenCall = fbCalls.find((u) => u.pathname.endsWith('/oauth/access_token'));
  assert.ok(tokenCall.searchParams.get('code_verifier'), 'PKCE verifier sent');
  const meCall = fbCalls.findLast((u) => u.pathname.endsWith('/me'));
  assert.match(meCall.searchParams.get('appsecret_proof'), /^[0-9a-f]{64}$/);
  assert.match(meCall.search, /fields=id,name,email&/, 'plain commas in the field list');
  assert.equal(meCall.searchParams.get('access_token'), 'fb-token');
  const ex = await w.call('/auth/exchange', { method: 'POST', body: { code: frag.get('ifc_handoff') } });
  assert.equal(ex.body.result, 'ok');
  assert.equal(ex.body.isNew, false, 'same account as the earlier code and Google sign-ins');
  assert.equal((await w.call('/auth/exchange', { method: 'POST', body: { code: frag.get('ifc_handoff') } })).body.result, 'expired');
  // The state was single use.
  assert.equal((await w.call(`/auth/facebook/callback?state=${f.searchParams.get('state')}&code=fbcode`, { headers: cookieOf(s) })).status, 400);
  const ids = await w.db.prepare("select provider from auth_identities where email = 'ana@example.test' order by provider").all();
  assert.deepEqual(ids.results.map((r) => r.provider), ['email', 'facebook', 'google']);
});

test('Facebook registration: a new person becomes a plain member, nothing more', async () => {
  const { frag } = await facebookRound({ id: 'fb-2', name: 'Femi Ade', email: 'femi@example.test' });
  const ex = await w.call('/auth/exchange', { method: 'POST', body: { code: frag.get('ifc_handoff') } });
  assert.equal(ex.body.isNew, true);
  const me = await w.call('/me', { token: ex.body.token });
  assert.equal(me.body.me.platform_role, 'member');
  assert.equal(me.body.me.display_name, 'Femi Ade');
});

test('Facebook: no email, a Google state, or missing settings are all refused', async () => {
  const { cb } = await facebookRound({ id: 'fb-3', name: 'No Email' });
  assert.match(cb.headers.get('location'), /ifc_error=facebook_email_not_shared/);
  assert.equal((await w.db.prepare("select count(*) as n from auth_identities where subject = 'fb-3'").first()).n, 0);
  // The email permission turned off: a clearer reason.
  fbPerms = { data: [{ permission: 'email', status: 'declined' }, { permission: 'public_profile', status: 'granted' }] };
  const declined = await facebookRound({ id: 'fb-3b', name: 'Declined Email' });
  assert.match(declined.cb.headers.get('location'), /ifc_error=facebook_email_declined/);
  fbPerms = { data: [{ permission: 'email', status: 'granted' }, { permission: 'public_profile', status: 'granted' }] };
  // A state made for Google can't finish a Facebook sign-in.
  const g = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback?join=1'), { headers: ip(21) });
  const gState = new URL(g.headers.get('location')).searchParams.get('state');
  assert.equal((await w.call(`/auth/facebook/callback?state=${gState}&code=x`, { headers: cookieOf(g) })).status, 400);
  // Off our sites: refused.
  assert.equal((await w.call('/auth/facebook/start?redirect_to=' + encodeURIComponent('https://evil.example/'))).status, 400);
  // Cancelled on Facebook's screen.
  const s = await w.call('/auth/facebook/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback?join=1'), { headers: ip(22) });
  const st = new URL(s.headers.get('location')).searchParams.get('state');
  assert.match((await w.call(`/auth/facebook/callback?state=${st}&error=access_denied`, { headers: cookieOf(s) })).headers.get('location'), /ifc_error=facebook_cancelled/);
  const bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  assert.equal((await bare.call('/auth/facebook/start?redirect_to=x')).body.error, 'facebook_not_set_up');
  await bare.mf.dispose();
});

test('Facebook with the join switch off: existing members get in, new people are turned away', async () => {
  await w.db.prepare("update community_modules set enabled = 0 where id = 'open_join'").run();
  const no = await facebookRound({ id: 'fb-4', name: 'Late', email: 'late-fb@example.test' });
  assert.match(no.cb.headers.get('location'), /ifc_error=join_closed/);
  const yes = await facebookRound({ id: 'fb-2', name: 'Femi Ade', email: 'femi@example.test' });
  assert.ok(yes.frag.get('ifc_handoff'));
  await w.db.prepare("update community_modules set enabled = 1 where id = 'open_join'").run();
});

test('dev test page offers all three ways in', async () => {
  const on = await startWorker({ bindings: { SIGNIN_TEST_PAGE: 'on' } });
  const r = await on.call('/auth/try');
  for (const t of ['Email me a code', 'Continue with Google', 'Continue with Facebook']) assert.ok(r.text.includes(t), t);
  await on.mf.dispose();
});

test('migration 0005 keeps existing sign-in links', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { Miniflare } = await import('miniflare');
  const { splitSql, root } = await import('./helpers.mjs');
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', compatibilityDate: '2026-08-01', d1Databases: { DB: 'm5' } });
  const db = await mf.getD1Database('DB');
  const files = readdirSync(root + 'migrations').sort();
  const run = async (f) => { for (const s of splitSql(readFileSync(root + 'migrations/' + f, 'utf8'))) await db.prepare(s).run(); };
  for (const f of files.filter((f) => f < '0005')) await run(f);
  await db.prepare("insert into profiles (id, email, display_name) values ('p1', 'keep@example.test', 'Keep')").run();
  await db.prepare("insert into auth_identities (provider, subject, profile_id, email) values ('google', 'g-keep', 'p1', 'keep@example.test')").run();
  await run('0005_facebook.sql');
  assert.equal((await db.prepare("select count(*) as n from auth_identities where subject = 'g-keep'").first()).n, 1);
  await db.prepare("insert into auth_identities (provider, subject, profile_id, email) values ('facebook', 'f-keep', 'p1', 'keep@example.test')").run();
  await mf.dispose();
});

// Joey, Nov 27: signing in with an address that has no account made one, and skipped Join's Terms box.
test('Sign in with an address that has no account: the code proves it, nothing is made, and Join can use the same code', async () => {
  const email = 'nobody.yet@example.test';
  const count = async (sql) => (await w.db.prepare(sql).bind(email).first()).n;
  await w.call('/auth/email/start', { method: 'POST', body: { email }, headers: ip(30) });
  const code = codeFor(email);
  const signIn = await w.call('/auth/email/verify', { method: 'POST', body: { email, code }, headers: ip(30) });
  assert.equal(signIn.status, 404);
  assert.deepEqual(signIn.body, { result: 'no_account' }, 'no session, no token');
  assert.equal(await count('select count(*) as n from profiles where email = ?1'), 0, 'no account made');
  assert.equal(await count('select count(*) as n from auth_identities where email = ?1'), 0, 'no sign-in link made');
  assert.equal(await count("select count(*) as n from audit_log where action = 'join' and detail like '%' || ?1 || '%'"), 0);
  // A wrong code still says wrong_code, never no_account, so only the code's owner learns there's no account.
  const wrong = await w.call('/auth/email/verify', { method: 'POST', body: { email, code: code === '000000' ? '111111' : '000000' }, headers: ip(30) });
  assert.equal(wrong.body.result, 'wrong_code');
  // Join (its Terms box ticked) uses the same code: one email, then the account.
  const joined = await w.call('/auth/email/verify', { method: 'POST', body: { email, code, join: true, name: 'Nia Brooks' }, headers: ip(30) });
  assert.equal(joined.body.result, 'ok');
  assert.equal(joined.body.isNew, true);
  assert.equal(await count('select count(*) as n from profiles where email = ?1'), 1);
  // Then the code is spent, as any code is.
  assert.equal((await w.call('/auth/email/verify', { method: 'POST', body: { email, code, join: true }, headers: ip(30) })).body.result, 'expired');
  // A member signs in from Sign in as before (no join flag needed).
  await w.call('/auth/email/start', { method: 'POST', body: { email }, headers: ip(30) });
  const back = await w.call('/auth/email/verify', { method: 'POST', body: { email, code: codeFor(email) }, headers: ip(30) });
  assert.equal(back.body.result, 'ok');
  assert.equal(back.body.isNew, false);
});

test('Google or Facebook from Sign in with no account: back with no_account, nothing made; from Join it joins', async () => {
  const email = 'gina.new@example.test';
  const start = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/auth/callback'), { headers: ip(31) });
  const g = new URL(start.headers.get('location'));
  googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
    nonce: g.searchParams.get('nonce'), sub: 'g-new', email, email_verified: true, name: 'Gina New' };
  const cb = await w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`, { headers: cookieOf(start) });
  const frag = new URLSearchParams(new URL(cb.headers.get('location')).hash.slice(1));
  assert.equal(frag.get('ifc_error'), 'no_account');
  assert.equal(frag.get('ifc_handoff'), null);
  assert.equal((await w.db.prepare('select count(*) as n from profiles where email = ?1').bind(email).first()).n, 0);
  assert.equal((await w.db.prepare("select count(*) as n from auth_identities where subject = 'g-new'").first()).n, 0);

  const fb = await facebookRound({ id: 'fb-new', name: 'Fay New', email: 'fay.new@example.test' }, 'https://ifc-staging.pages.dev/auth/callback');
  assert.equal(fb.frag.get('ifc_error'), 'no_account');
  assert.equal((await w.db.prepare("select count(*) as n from profiles where email = 'fay.new@example.test'").first()).n, 0);
  // join=0 or any other value is not Join.
  const other = await facebookRound({ id: 'fb-new', name: 'Fay New', email: 'fay.new@example.test' }, 'https://ifc-staging.pages.dev/auth/callback?join=yes');
  assert.equal(other.frag.get('ifc_error'), 'no_account');

  const joined = await facebookRound({ id: 'fb-new', name: 'Fay New', email: 'fay.new@example.test' }, 'https://ifc-staging.pages.dev/auth/callback?join=1');
  const ex = await w.call('/auth/exchange', { method: 'POST', body: { code: joined.frag.get('ifc_handoff') } });
  assert.equal(ex.body.isNew, true);
});
