// Passkeys and Sign in with Apple: both switches start off, then every check on each path. The passkey is a software
// authenticator made here with Web Crypto; Apple's token address is a fake that checks the client secret's signature.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const RP = 'theindiefilmcollective.org';
const ORIGIN = 'https://api-dev.theindiefilmcollective.org';
const enc = new TextEncoder();
const b64u = (b) => Buffer.from(b).toString('base64url');
const fromB64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const ip = (n) => ({ 'cf-connecting-ip': '198.51.100.' + n });

// A tiny CBOR writer for the authenticator's answers.
function cbor(v) {
  const head = (major, n) => n < 24 ? [major << 5 | n] : n < 256 ? [major << 5 | 24, n] : [major << 5 | 25, n >> 8, n & 255];
  if (typeof v === 'number') return Uint8Array.from(v >= 0 ? head(0, v) : head(1, -1 - v));
  if (typeof v === 'string') { const b = enc.encode(v); return Uint8Array.from([...head(3, b.length), ...b]); }
  if (v instanceof Uint8Array) return Uint8Array.from([...head(2, v.length), ...v]);
  if (v instanceof Map) { const parts = [Uint8Array.from(head(5, v.size))]; for (const [k, x] of v) parts.push(cbor(k), cbor(x)); return Uint8Array.from(parts.flatMap((p) => [...p])); }
  throw new Error('cbor writer: ' + typeof v);
}
const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const concat = (...a) => Uint8Array.from(a.flatMap((x) => [...x]));
// ECDSA raw r||s to DER, as real authenticators send it.
function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = concat([0], b); return concat([2, b.length], b); };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat([0x30, body.length], body);
}

async function makeAuthenticator() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const credId = crypto.getRandomValues(new Uint8Array(32));
  let counter = 0;
  const authData = async ({ attested = false, rpId = RP, flags = 0x05 } = {}) => {
    const c = counter++;
    const parts = [await sha(enc.encode(rpId)), [flags | (attested ? 0x40 : 0)], [c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255]];
    if (attested) {
      const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, fromB64u(jwk.x)], [-3, fromB64u(jwk.y)]]);
      parts.push(new Uint8Array(16), [0, credId.length], credId, cbor(cose));
    }
    return concat(...parts);
  };
  const clientData = (type, challenge, origin = ORIGIN) => enc.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64u(credId),
    async create(challenge, opts = {}) {
      const cd = clientData('webauthn.create', challenge, opts.origin);
      const att = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', await authData({ attested: true, rpId: opts.rpId, flags: opts.flags })]]));
      return { id: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(cd), attestationObject: b64u(att), transports: ['internal'] } };
    },
    async get(challenge, userHandle, opts = {}) {
      const cd = clientData('webauthn.get', challenge, opts.origin);
      const ad = await authData({ rpId: opts.rpId, flags: opts.flags });
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, opts.key || keys.privateKey, concat(ad, await sha(cd))));
      return { id: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(rawToDer(sig)), userHandle } };
    },
    setCounter(n) { counter = n; },
  };
}

// Apple: a key like Joey's .p8, and the fake token address's answers.
let appleKeys, appleClaims = null;
const appleTokenCalls = [];
let w;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();

before(async () => {
  appleKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', appleKeys.privateKey)).toString('base64');
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test',
      ALLOWED_ORIGINS: 'https://ifc-staging.pages.dev,' + ORIGIN,
      PASSKEY_RP_ID: RP, PASSKEY_ORIGINS: ORIGIN,
      APPLE_SERVICES_ID: 'org.theindiefilmcollective.signin', APPLE_TEAM_ID: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567',
      APPLE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`,
      APPLE_CALLBACK_URL: 'https://data.local/auth/apple/callback',
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') return new Response('{"messageId":"x"}', { status: 201 });
      if (u.hostname === 'appleid.apple.com' && u.pathname === '/auth/token') {
        const form = Object.fromEntries(new URLSearchParams(await req.text()));
        appleTokenCalls.push(form);
        const [h, p, s] = form.client_secret.split('.');
        const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, appleKeys.publicKey, fromB64u(s), enc.encode(h + '.' + p));
        if (!ok) return Response.json({ error: 'invalid_client' }, { status: 400 });
        return Response.json({ id_token: 'x.' + b64u(enc.encode(JSON.stringify(appleClaims))) + '.sig', access_token: 'a' });
      }
      return new Response('blocked in tests', { status: 599 });
    },
  });
});
after(() => w?.mf.dispose());

// A member with a fresh session (the emailed-code path itself is covered in auth.test.mjs).
async function signedIn(email) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, ?2, 'Test Member', ?3)").bind(id, email, 'm' + id.slice(0, 8)).run();
  const token = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await w.db.prepare("insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)")
    .bind(Buffer.from(await sha(enc.encode(token))).toString('hex'), id, new Date(Date.now() + 86400e3).toISOString()).run();
  return { id, token };
}

test('both switches start off: nothing opens and the sign-in page is told so', async () => {
  const o = await w.call('/auth/options');
  assert.deepEqual(o.body, { passkeys: false, apple: false });
  assert.equal((await w.call('/auth/passkey/start', { method: 'POST', body: {} })).status, 404);
  assert.equal((await w.call('/auth/apple/start?redirect_to=' + encodeURIComponent(ORIGIN + '/auth/try'))).status, 404);
  const rows = await w.db.prepare("select id, enabled from community_modules where id in ('signin_passkeys', 'signin_apple') order by id").all();
  assert.deepEqual(rows.results.map((r) => [r.id, r.enabled]), [['signin_apple', 0], ['signin_passkeys', 0]]);
});

test('passkeys: add one, sign in with it, list, rename, remove; every check refuses a bad answer', async () => {
  await setModule('signin_passkeys', true);
  assert.equal((await w.call('/auth/options')).body.passkeys, true);
  const m = await signedIn('pk@example.test');
  const dev = await makeAuthenticator();

  const s1 = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  assert.equal(s1.status, 200);
  assert.equal(s1.body.rp.id, RP);
  assert.equal(s1.body.authenticatorSelection.userVerification, 'required');
  // Wrong origin and wrong relying party are refused, and a refused answer uses up its challenge.
  const badOrigin = await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { credential: await dev.create(s1.body.challenge, { origin: 'https://evil.example' }) } });
  assert.equal(badOrigin.body.result, 'refused');
  const s2 = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  const badRp = await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { credential: await dev.create(s2.body.challenge, { rpId: 'evil.example' }) } });
  assert.equal(badRp.body.result, 'refused');
  const s3 = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  const noUv = await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { credential: await dev.create(s3.body.challenge, { flags: 0x01 }) } });
  assert.equal(noUv.body.result, 'refused', 'needs Face ID, fingerprint or the device lock');

  const s4 = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  const added = await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { name: 'Joey’s phone', credential: await dev.create(s4.body.challenge) } });
  assert.equal(added.body.result, 'ok');
  // The same challenge can't be used twice.
  assert.equal((await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { credential: await dev.create(s4.body.challenge) } })).body.result, 'refused');
  const s5 = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  assert.deepEqual(s5.body.excludeCredentials.map((c) => c.id), [dev.id], 'the browser is told this device already has one');

  const listed = await w.call('/auth/passkeys', { token: m.token });
  assert.equal(listed.body.length, 1);
  assert.equal(listed.body[0].name, 'Joey’s phone');
  assert.ok(!JSON.stringify(listed.body).includes('public'), 'the key itself is never sent back');

  // Sign in.
  const userHandle = b64u(enc.encode(m.id));
  const g1 = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  assert.equal(g1.body.rpId, RP);
  const ok = await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g1.body.challenge, userHandle) }, headers: ip(1) });
  assert.equal(ok.body.result, 'ok');
  const me = await w.call('/me', { token: ok.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.me?.id ?? me.body.id, m.id);
  const audit = await w.db.prepare("select action, detail from audit_log where actor_id = ?1 and area = 'auth' order by rowid").bind(m.id).all();
  assert.deepEqual(audit.results.map((a) => a.action), ['passkey_added', 'sign_in']);

  // Refusals at sign-in: a reused challenge, another key, another user handle, a counter that went back, wrong origin.
  assert.equal((await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g1.body.challenge, userHandle) } })).body.result, 'refused');
  const other = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const g2 = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  assert.equal((await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g2.body.challenge, userHandle, { key: other.privateKey }) } })).body.result, 'refused');
  const g3 = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  assert.equal((await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g3.body.challenge, b64u(enc.encode('someone-else'))) } })).body.result, 'refused');
  const g4 = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  dev.setCounter(1);
  assert.equal((await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g4.body.challenge, userHandle) } })).body.result, 'refused', 'a copied passkey');
  const g5 = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  dev.setCounter(50);
  assert.equal((await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g5.body.challenge, userHandle, { origin: 'https://evil.example' }) } })).body.result, 'refused');

  // Rename, then remove (needs a recent sign-in: an old session is asked to sign in again).
  assert.equal((await w.call('/auth/passkeys/' + dev.id, { method: 'PATCH', token: m.token, body: { name: 'Work laptop' } })).body.result, 'ok');
  // Made an hour ago: past the recent-sign-in window, still inside SESSION_MAX_DAYS (audit M3).
  await w.db.prepare('update sessions set created_at = ?2 where profile_id = ?1').bind(m.id, new Date(Date.now() - 3600e3).toISOString()).run();
  assert.equal((await w.call('/auth/passkeys/' + dev.id, { method: 'DELETE', token: m.token })).body.error, 'sign_in_again');
  assert.equal((await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} })).body.error, 'sign_in_again');
  const fresh = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(1) });
  dev.setCounter(60);
  const again = await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(fresh.body.challenge, userHandle) } });
  assert.equal((await w.call('/auth/passkeys/' + dev.id, { method: 'DELETE', token: again.body.token })).body.result, 'ok');
  assert.equal((await w.call('/auth/passkeys', { token: again.body.token })).body.length, 0);

  // Signed out: none of the member routes answer.
  assert.equal((await w.call('/auth/passkeys')).status, 401);
  assert.equal((await w.call('/auth/passkeys/add/start', { method: 'POST', body: {} })).status, 401);
  await setModule('signin_passkeys', false);
});

test('passkeys: a member in the trash cannot sign in with a passkey', async () => {
  await setModule('signin_passkeys', true);
  const m = await signedIn('trash@example.test');
  const dev = await makeAuthenticator();
  const s = await w.call('/auth/passkeys/add/start', { method: 'POST', token: m.token, body: {} });
  assert.equal((await w.call('/auth/passkeys/add/finish', { method: 'POST', token: m.token, body: { credential: await dev.create(s.body.challenge) } })).body.result, 'ok');
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(m.id, new Date().toISOString()).run();
  const g = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip(2) });
  const r = await w.call('/auth/passkey/finish', { method: 'POST', body: { credential: await dev.get(g.body.challenge, b64u(enc.encode(m.id))) } });
  assert.equal(r.body.result, 'account_paused');
  await setModule('signin_passkeys', false);
});

// Apple ------------------------------------------------------------------------------------------------------------

const appleStart = async (back = ORIGIN + '/auth/try?join=1') => {
  const r = await w.call('/auth/apple/start?redirect_to=' + encodeURIComponent(back), { headers: ip(3) });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  return { loc, cookie: r.headers.get('set-cookie') };
};
const applePost = (cookie, fields) => w.mf.dispatchFetch('https://data.local/auth/apple/callback', {
  method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie.split(';')[0] } : {}) },
  body: new URLSearchParams(fields).toString(),
});
const claimsFor = (loc, extra = {}) => ({ iss: 'https://appleid.apple.com', aud: 'org.theindiefilmcollective.signin', exp: Math.floor(Date.now() / 1000) + 600,
  nonce: loc.searchParams.get('nonce'), sub: '001234.apple-user', email: 'ana.apple@example.test', email_verified: 'true', ...extra });

test('Apple: start sends people to Apple with form_post and a SameSite=None browser cookie', async () => {
  await setModule('signin_apple', true);
  assert.equal((await w.call('/auth/options')).body.apple, true);
  const { loc, cookie } = await appleStart();
  assert.equal(loc.origin + loc.pathname, 'https://appleid.apple.com/auth/authorize');
  assert.equal(loc.searchParams.get('response_mode'), 'form_post');
  assert.equal(loc.searchParams.get('client_id'), 'org.theindiefilmcollective.signin');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://data.local/auth/apple/callback');
  assert.match(cookie, /^__Host-ifc_oauth_apple=.*HttpOnly; Secure; SameSite=None/);
  assert.equal((await w.call('/auth/apple/start?redirect_to=' + encodeURIComponent('https://evil.example/'))).status, 400);
  await setModule('signin_apple', false);
});

test('Apple: signs in, makes the account once with the first-time name, and checks every claim', async () => {
  await setModule('signin_apple', true);
  let { loc, cookie } = await appleStart();
  appleClaims = claimsFor(loc);
  const r = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'c1', user: JSON.stringify({ name: { firstName: 'Ana', lastName: 'Apple' } }) });
  assert.equal(r.status, 303);
  const back = new URL(r.headers.get('location'));
  const handoff = new URLSearchParams(back.hash.slice(1)).get('ifc_handoff');
  assert.ok(handoff, back.hash);
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  // The client secret Apple got was signed by the key in settings, and is short-lived.
  const secretClaims = JSON.parse(Buffer.from(appleTokenCalls.at(-1).client_secret.split('.')[1], 'base64url'));
  assert.equal(secretClaims.iss, 'TEAM123456');
  assert.equal(secretClaims.sub, 'org.theindiefilmcollective.signin');
  assert.ok(secretClaims.exp - secretClaims.iat <= 300);
  const x = await w.call('/auth/exchange', { method: 'POST', body: { code: handoff } });
  assert.equal(x.body.isNew, true);
  const p = await w.db.prepare("select display_name from profiles where email = 'ana.apple@example.test'").first();
  assert.equal(p.display_name, 'Ana Apple');

  // Second sign-in: same account, no new one.
  ({ loc, cookie } = await appleStart());
  appleClaims = claimsFor(loc);
  const r2 = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'c2' });
  const x2 = await w.call('/auth/exchange', { method: 'POST', body: { code: new URLSearchParams(new URL(r2.headers.get('location')).hash.slice(1)).get('ifc_handoff') } });
  assert.equal(x2.body.isNew, false);

  // Claims that must be right.
  for (const bad of [{ aud: 'someone.else' }, { iss: 'https://evil.example' }, { exp: 1 }, { nonce: 'wrong' }, { email_verified: 'false' }]) {
    ({ loc, cookie } = await appleStart());
    appleClaims = claimsFor(loc, bad);
    const rb = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'c3' });
    assert.match(rb.headers.get('location'), /ifc_error=apple_unverified/, JSON.stringify(bad));
  }
  // No cookie (another browser) or a used state: expired, and Apple is never asked.
  ({ loc, cookie } = await appleStart());
  const calls = appleTokenCalls.length;
  assert.equal((await applePost(null, { state: loc.searchParams.get('state'), code: 'c4' })).status, 400);
  assert.equal(appleTokenCalls.length, calls);
  // Cancelled at Apple.
  ({ loc, cookie } = await appleStart());
  const rc = await applePost(cookie, { state: loc.searchParams.get('state'), error: 'user_cancelled_authorize' });
  assert.match(rc.headers.get('location'), /ifc_error=apple_cancelled/);
  await setModule('signin_apple', false);
});

test('Apple: a hidden-email (relay) address never joins an existing account by email', async () => {
  await setModule('signin_apple', true);
  await signedIn('abc123@privaterelay.appleid.com');
  let { loc, cookie } = await appleStart();
  appleClaims = claimsFor(loc, { sub: '009999.relay-user', email: 'abc123@privaterelay.appleid.com', is_private_email: 'true' });
  const r = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'c5' });
  assert.match(r.headers.get('location'), /ifc_error=email_in_use/);
  assert.equal(await w.db.prepare("select count(*) as n from auth_identities where provider = 'apple' and subject = '009999.relay-user'").first('n'), 0);
  // A new relay address makes its own account.
  ({ loc, cookie } = await appleStart());
  appleClaims = claimsFor(loc, { sub: '008888.relay-user', email: 'zzz999@privaterelay.appleid.com', is_private_email: 'true' });
  const r2 = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'c6' });
  assert.match(r2.headers.get('location'), /ifc_handoff=/);
  await setModule('signin_apple', false);
});

test('migration 0013 keeps every existing sign-in link and starts both switches off', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { Miniflare } = await import('miniflare');
  const { splitSql, root } = await import('./helpers.mjs');
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', compatibilityDate: '2026-08-01', d1Databases: { DB: 'm13' } });
  const db = await mf.getD1Database('DB');
  const run = async (f) => { for (const s of splitSql(readFileSync(root + 'migrations/' + f, 'utf8'))) await db.prepare(s).run(); };
  for (const f of readdirSync(root + 'migrations').sort().filter((f) => f < '0013')) await run(f);
  await db.prepare("insert into profiles (id, email, display_name) values ('p1', 'keep@example.test', 'Keep')").run();
  for (const [prov, sub] of [['email', 'keep@example.test'], ['google', 'g-keep'], ['facebook', 'f-keep']]) {
    await db.prepare("insert into auth_identities (provider, subject, profile_id, email, last_used_at) values (?1, ?2, 'p1', 'keep@example.test', '2026-11-27T00:00:00.000Z')").bind(prov, sub).run();
  }
  await run('0013_passkeys_apple.sql');
  const kept = await db.prepare("select provider, subject, last_used_at from auth_identities where profile_id = 'p1' order by provider").all();
  assert.deepEqual(kept.results.map((r) => [r.provider, r.subject, r.last_used_at]),
    [['email', 'keep@example.test', '2026-11-27T00:00:00.000Z'], ['facebook', 'f-keep', '2026-11-27T00:00:00.000Z'], ['google', 'g-keep', '2026-11-27T00:00:00.000Z']]);
  await db.prepare("insert into auth_identities (provider, subject, profile_id, email) values ('apple', 'a-keep', 'p1', 'keep@example.test')").run();
  const sw = await db.prepare("select id, enabled from community_modules where id like 'signin_%' order by id").all();
  assert.deepEqual(sw.results.map((r) => [r.id, r.enabled]), [['signin_apple', 0], ['signin_passkeys', 0]]);
  await mf.dispose();
});

// Joey, Nov 27: only Join makes accounts. Apple from Sign in (no join=1) with no account comes back no_account.
test('Apple from Sign in with no account: back with no_account, nothing made', async () => {
  await setModule('signin_apple', true);
  const { loc, cookie } = await appleStart(ORIGIN + '/auth/try');
  appleClaims = claimsFor(loc, { sub: '009999.apple-new', email: 'nia.apple@example.test' });
  const r = await applePost(cookie, { state: loc.searchParams.get('state'), code: 'n1' });
  const frag = new URLSearchParams(new URL(r.headers.get('location')).hash.slice(1));
  assert.equal(frag.get('ifc_error'), 'no_account');
  assert.equal(frag.get('ifc_handoff'), null);
  assert.equal(await w.db.prepare("select count(*) as n from profiles where email = 'nia.apple@example.test'").first('n'), 0);
  assert.equal(await w.db.prepare("select count(*) as n from auth_identities where subject = '009999.apple-new'").first('n'), 0);
  await setModule('signin_apple', false);
});
