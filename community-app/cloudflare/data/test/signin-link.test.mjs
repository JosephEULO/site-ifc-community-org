// Settings > Sign-in methods: connecting Google, Facebook or Apple to the account the member is signed in to, whatever
// email the provider shares; refused when the identity belongs to someone else; disconnecting, never the last way in;
// every connect and disconnect audited in area "access". Google, Facebook and Apple are fakes. All data is synthetic.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const SITE = 'https://ifc-staging.pages.dev';
const enc = new TextEncoder();
const b64u = (b) => Buffer.from(b).toString('base64url');
const fromB64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const ip = (n) => ({ 'cf-connecting-ip': '192.0.2.' + n });
const cookieOf = (res) => ({ Cookie: res.headers.get('set-cookie').split(';')[0] });

let w, appleKeys;
let googleClaims = null, appleClaims = null, fbMe = null;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();

before(async () => {
  appleKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', appleKeys.privateKey)).toString('base64');
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test',
      GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fake', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
      FACEBOOK_APP_ID: 'fb-app-1', FACEBOOK_APP_SECRET: 'fb-secret',
      APPLE_SERVICES_ID: 'org.theindiefilmcollective.signin', APPLE_TEAM_ID: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567',
      APPLE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`,
      APPLE_CALLBACK_URL: 'https://data.local/auth/apple/callback',
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') return new Response('{"messageId":"x"}', { status: 201 });
      if (u.hostname === 'oauth2.googleapis.com') return Response.json({ id_token: 'x.' + b64u(enc.encode(JSON.stringify(googleClaims))) + '.sig' });
      if (u.hostname === 'graph.facebook.com') {
        if (u.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fb-token' });
        if (u.pathname.endsWith('/me/permissions')) return Response.json({ data: [{ permission: 'email', status: 'granted' }] });
        if (u.pathname.endsWith('/me')) return Response.json(fbMe);
      }
      if (u.hostname === 'appleid.apple.com' && u.pathname === '/auth/token') {
        return Response.json({ id_token: 'x.' + b64u(enc.encode(JSON.stringify(appleClaims))) + '.sig' });
      }
      return new Response('blocked in tests', { status: 599 });
    },
  });
  await setModule('signin_apple', true);
});
after(() => w?.mf.dispose());

/** A member with a session made `ageMinutes` ago (fresh by default). */
async function member(email, ageMinutes = 0) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, ?2, 'Test Member', ?3)").bind(id, email, 'm' + id.slice(0, 8)).run();
  await w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id).run();
  const token = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at, created_at) values (?1, ?2, ?3, ?4)')
    .bind(Buffer.from(await sha(enc.encode(token))).toString('hex'), id, new Date(Date.now() + 86400e3).toISOString(),
      new Date(Date.now() - ageMinutes * 60e3).toISOString()).run();
  return { id, token };
}

const linkStart = (m, provider, back = SITE + '/settings') =>
  w.call('/auth/link/start', { method: 'POST', token: m.token, body: { provider, redirect_to: back } });
/** Follows the start address from /auth/link/start as the browser would: the provider's page, then its cookie. */
async function openStart(url) {
  const u = new URL(url);
  const r = await w.call(u.pathname + u.search, { headers: ip(1) });
  return r;
}
const fragOf = (res) => new URLSearchParams(new URL(res.headers.get('location')).hash.slice(1));
const identities = (profileId) => w.db.prepare('select provider, subject from auth_identities where profile_id = ?1 order by provider').bind(profileId).all().then((r) => r.results);
const profileCount = () => w.db.prepare('select count(*) as n from profiles').first('n');

async function googleLink(m, sub, email) {
  const s = await linkStart(m, 'google');
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const start = await openStart(s.body.url);
  assert.equal(start.status, 302);
  const g = new URL(start.headers.get('location'));
  googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
    nonce: g.searchParams.get('nonce'), sub, email, email_verified: true, name: 'Someone' };
  return w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`, { headers: cookieOf(start) });
}

async function appleLink(m, sub, email) {
  const s = await linkStart(m, 'apple');
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const start = await openStart(s.body.url);
  const loc = new URL(start.headers.get('location'));
  appleClaims = { iss: 'https://appleid.apple.com', aud: 'org.theindiefilmcollective.signin', exp: Math.floor(Date.now() / 1000) + 600,
    nonce: loc.searchParams.get('nonce'), sub, email, email_verified: 'true' };
  return w.mf.dispatchFetch('https://data.local/auth/apple/callback', {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: start.headers.get('set-cookie').split(';')[0] },
    body: new URLSearchParams({ state: loc.searchParams.get('state'), code: 'c1' }).toString(),
  });
}

test('the owner case: Apple with a different email joins the signed-in account, and later Apple sign-in reaches it', async () => {
  const m = await member('owner@example.test');
  const before = await profileCount();
  const cb = await appleLink(m, '000111.apple-owner', 'someone.else@example.test');
  assert.equal(cb.status, 303);
  assert.equal(fragOf(cb).get('ifc_linked'), 'apple');
  assert.ok(!fragOf(cb).get('ifc_handoff'), 'connecting makes no new session');
  assert.equal(await profileCount(), before, 'no new account');
  assert.deepEqual(await identities(m.id), [{ provider: 'apple', subject: '000111.apple-owner' }]);
  assert.equal(await w.db.prepare('select email from profiles where id = ?1').bind(m.id).first('email'), 'owner@example.test', 'account email unchanged');

  // Signing in with Apple from the Sign in page (no join=1) now reaches the same account.
  const s = await w.call('/auth/apple/start?redirect_to=' + encodeURIComponent(SITE + '/auth/callback'), { headers: ip(2) });
  const loc = new URL(s.headers.get('location'));
  appleClaims = { ...appleClaims, nonce: loc.searchParams.get('nonce') };
  const signIn = await w.mf.dispatchFetch('https://data.local/auth/apple/callback', {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: s.headers.get('set-cookie').split(';')[0] },
    body: new URLSearchParams({ state: loc.searchParams.get('state'), code: 'c2' }).toString(),
  });
  const ex = await w.call('/auth/exchange', { method: 'POST', body: { code: fragOf(signIn).get('ifc_handoff') } });
  assert.equal(ex.body.result, 'ok');
  assert.equal(ex.body.isNew, false);
  const me = await w.call('/me', { token: ex.body.token });
  assert.equal(me.body.me.id, m.id);

  const audit = await w.db.prepare("select area, action, detail from audit_log where actor_id = ?1 and action = 'connect_signin'").bind(m.id).all();
  assert.deepEqual(audit.results.map((r) => [r.area, JSON.parse(r.detail).provider]), [['access', 'apple']]);
});

test('/auth/methods: what is connected and what can be connected; members only', async () => {
  const m = await member('methods@example.test');
  await googleLink(m, 'g-methods', 'methods.google@example.test');
  const r = await w.call('/auth/methods', { token: m.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.email, { address: 'methods@example.test', works: true });
  assert.equal(r.body.providers.google.connected, true);
  assert.equal(r.body.providers.google.email, 'methods.google@example.test');
  assert.equal(r.body.providers.facebook.connected, false);
  assert.deepEqual([r.body.providers.google.available, r.body.providers.facebook.available, r.body.providers.apple.available], [true, true, true]);
  assert.equal(r.body.passkeys, 0);
  assert.equal((await w.call('/auth/methods')).status, 401);
});

test('refused when that Google account already belongs to another member: nothing moves', async () => {
  const a = await member('a.owner@example.test');
  const b = await member('b.other@example.test');
  assert.equal(fragOf(await googleLink(a, 'g-shared', 'shared@example.test')).get('ifc_linked'), 'google');
  const cb = await googleLink(b, 'g-shared', 'shared@example.test');
  assert.equal(fragOf(cb).get('ifc_error'), 'linked_elsewhere');
  assert.deepEqual(await identities(a.id), [{ provider: 'google', subject: 'g-shared' }]);
  assert.deepEqual(await identities(b.id), []);
  // Connecting the same one again to its own account is fine and changes nothing.
  const again = await w.call('/auth/link/start', { method: 'POST', token: a.token, body: { provider: 'google', redirect_to: SITE + '/settings' } });
  assert.equal(again.body.error, 'already_connected');
});

test('Facebook connects even when it keeps the email back; the account keeps its own address', async () => {
  const m = await member('fb.member@example.test');
  const s = await linkStart(m, 'facebook');
  const start = await openStart(s.body.url);
  const f = new URL(start.headers.get('location'));
  fbMe = { id: 'fb-123', name: 'Fb Member' };
  const cb = await w.call(`/auth/facebook/callback?state=${f.searchParams.get('state')}&code=abc`, { headers: cookieOf(start) });
  assert.equal(fragOf(cb).get('ifc_linked'), 'facebook');
  const row = await w.db.prepare("select profile_id, email from auth_identities where provider = 'facebook' and subject = 'fb-123'").first();
  assert.deepEqual(row, { profile_id: m.id, email: 'fb.member@example.test' });
});

test('link start: needs a recent sign-in, a known provider that is set up, and one of our own addresses', async () => {
  const stale = await member('stale@example.test', 30);
  const r = await linkStart(stale, 'google');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'sign_in_again');
  const m = await member('fresh@example.test');
  assert.equal((await linkStart(m, 'myspace')).status, 400);
  assert.equal((await linkStart(m, 'google', 'https://evil.example/settings')).body.error, 'bad_redirect');
  assert.equal((await w.call('/auth/link/start', { method: 'POST', body: { provider: 'google', redirect_to: SITE } })).status, 401);
  await setModule('signin_apple', false);
  const off = await linkStart(m, 'apple');
  assert.equal(off.status, 503);
  assert.equal(off.body.error, 'apple_not_set_up');
  await setModule('signin_apple', true);
});

test('a link ticket works once, only for its provider, and never as a session hand-off', async () => {
  const m = await member('ticket@example.test');
  const s = await linkStart(m, 'google');
  const ticket = new URL(s.body.url).searchParams.get('link');
  assert.match(ticket, /^[A-Za-z0-9_-]{40,64}$/);
  // Not a hand-off code: /auth/exchange can't turn it into a session.
  assert.equal((await w.call('/auth/exchange', { method: 'POST', body: { code: ticket } })).body.result, 'expired');
  // Made for Google: Facebook's start refuses it, and sends the browser back with link_expired.
  const fb = await w.call(`/auth/facebook/start?redirect_to=${encodeURIComponent(SITE + '/settings')}&link=${ticket}`, { headers: ip(3) });
  assert.equal(fragOf(fb).get('ifc_error'), 'link_expired');
  // Used once by Google's start; a second use is refused too, and no state is stored for it.
  assert.equal((await openStart(s.body.url)).status, 302);
  const again = await openStart(s.body.url);
  assert.equal(fragOf(again).get('ifc_error'), 'link_expired');
  // A made-up ticket.
  const fake = await w.call(`/auth/google/start?redirect_to=${encodeURIComponent(SITE + '/settings')}&link=${'x'.repeat(43)}`, { headers: ip(3) });
  assert.equal(fragOf(fake).get('ifc_error'), 'link_expired');
});

test('a plain sign-in callback never links, even if a link was made for another sign-in', async () => {
  const m = await member('plain@example.test');
  await linkStart(m, 'google'); // a ticket that is never used
  const start = await w.call('/auth/google/start?redirect_to=' + encodeURIComponent(SITE + '/auth/callback'), { headers: ip(4) });
  const g = new URL(start.headers.get('location'));
  googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
    nonce: g.searchParams.get('nonce'), sub: 'g-plain-stranger', email: 'stranger@example.test', email_verified: true };
  const cb = await w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`, { headers: cookieOf(start) });
  assert.equal(fragOf(cb).get('ifc_error'), 'no_account');
  assert.deepEqual(await identities(m.id), []);
});

test('disconnect: needs a recent sign-in, is audited, and never removes the last way in', async () => {
  const m = await member('two.ways@example.test');
  await googleLink(m, 'g-two', 'two.google@example.test');
  const stale = { ...m };
  await w.db.prepare('update sessions set created_at = ?2 where profile_id = ?1').bind(m.id, new Date(Date.now() - 30 * 60e3).toISOString()).run();
  assert.equal((await w.call('/auth/methods/google', { method: 'DELETE', token: stale.token })).body.error, 'sign_in_again');
  await w.db.prepare('update sessions set created_at = ?2 where profile_id = ?1').bind(m.id, new Date().toISOString()).run();
  assert.equal((await w.call('/auth/methods/facebook', { method: 'DELETE', token: m.token })).status, 404);
  const ok = await w.call('/auth/methods/google', { method: 'DELETE', token: m.token });
  assert.equal(ok.body.result, 'ok');
  assert.deepEqual(await identities(m.id), []);
  const audit = await w.db.prepare("select area, detail from audit_log where actor_id = ?1 and action = 'disconnect_signin'").bind(m.id).all();
  assert.deepEqual(audit.results.map((r) => [r.area, JSON.parse(r.detail).provider]), [['access', 'google']]);

  // An account whose email can't get codes (.invalid) and whose only way in is Apple keeps Apple.
  const only = await member('only.apple@example.invalid');
  await appleLink(only, '000222.only', 'only@privaterelay.appleid.com');
  const last = await w.call('/auth/methods/apple', { method: 'DELETE', token: only.token });
  assert.equal(last.status, 409);
  assert.equal(last.body.error, 'last_method');
  assert.equal((await identities(only.id)).length, 1);
});

test('signin_linking switch: on with no row; off refuses new connections and a callback already under way, disconnect still works', async () => {
  assert.equal(await w.db.prepare("select count(*) as n from community_modules where id = 'signin_linking'").first('n'), 0, 'no row: on by default');
  const m = await member('switch@example.test');
  assert.equal((await w.call('/auth/methods', { token: m.token })).body.linking, true);
  await googleLink(m, 'g-switch', 'switch.google@example.test');

  // A connect started while on, finished after the switch went off: nothing is connected.
  const other = await member('switch.two@example.test');
  const s = await linkStart(other, 'google');
  const start = await openStart(s.body.url);
  const g = new URL(start.headers.get('location'));
  await setModule('signin_linking', false);
  googleClaims = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
    nonce: g.searchParams.get('nonce'), sub: 'g-switch-2', email: 'switch.two.google@example.test', email_verified: true };
  const cb = await w.call(`/auth/google/callback?state=${g.searchParams.get('state')}&code=abc`, { headers: cookieOf(start) });
  assert.equal(fragOf(cb).get('ifc_error'), 'linking_off');
  assert.deepEqual(await identities(other.id), []);

  const off = await linkStart(other, 'facebook');
  assert.equal(off.status, 404);
  assert.equal(off.body.error, 'linking_off');
  assert.equal((await w.call('/auth/methods', { token: m.token })).body.linking, false);
  // Already connected methods keep working and can still be disconnected.
  assert.equal((await w.call('/auth/methods/google', { method: 'DELETE', token: m.token })).body.result, 'ok');
  await setModule('signin_linking', true);
  assert.equal((await linkStart(other, 'facebook')).status, 200);
});
