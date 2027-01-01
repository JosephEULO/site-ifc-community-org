// Sign in sends non-members to the main site (migrations/0083_signin_to_front_site.sql, src/modules/signinFrontSite.js; owner,
// Dec 25, 2026). Every way in: emailed code, Google, Facebook, Facebook without an email, Apple and passkeys. Three
// people each time: a member (signs in), someone with a live invite (on to Join, no reason) and a stranger (reason
// front_site). Off, every answer is as before. And an invited person who joins still owes the welcome steps.
// The second half is finish_signup_first: an invited person whose sign-up on the main site isn't complete gets the reason
// finish_signup and no account; whoever finished it joins, and what they gave there fills their profile.
// The third is approve_after_signup: the Super Admin's OK comes between the finished sign-up and the account.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const APP = 'https://ifc-staging.pages.dev';
const BACK = APP + '/auth/callback';
const JOIN = BACK + '?join=1';
const b64u = (b) => Buffer.from(b).toString('base64url');
const enc = new TextEncoder();
const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const sent = [];
let claims = null; let fbMe = null; let w; let n = 0; let front; let media;
const ip = () => ({ 'cf-connecting-ip': `198.51.${100 + (n >> 8)}.${(n++ & 255)}` });
const jwt = () => 'x.' + b64u(JSON.stringify(claims)) + '.sig';

before(async () => {
  const key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', key.privateKey)).toString('base64');
  w = await startWorker({
    d1: { FRONT_DB: 'front-db-' + Math.random() }, r2: { MEDIA: 'media-' + Math.random() },
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', EMAIL_CODES_PER_DAY: '500', APP_ORIGIN: APP,
      GOOGLE_CLIENT_ID: 'g-client', GOOGLE_CLIENT_SECRET: 'fake', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
      FACEBOOK_APP_ID: 'fb-app-1', FACEBOOK_APP_SECRET: 'fb-secret', PASSKEY_RP_ID: 'ifc-staging.pages.dev', PASSKEY_ORIGINS: APP,
      APPLE_SERVICES_ID: 'apple-client', APPLE_TEAM_ID: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567', APPLE_CALLBACK_URL: 'https://data.local/auth/apple/callback',
      APPLE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${pkcs8}\n-----END PRIVATE KEY-----`,
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      if (u.hostname === 'oauth2.googleapis.com' || u.hostname === 'appleid.apple.com') return Response.json({ id_token: jwt(), access_token: 'a' });
      if (u.hostname === 'graph.facebook.com') {
        if (u.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fb-token', token_type: 'bearer' });
        if (u.pathname.endsWith('/me/permissions')) return Response.json({ data: [{ permission: 'email', status: 'granted' }] });
        return Response.json(fbMe);
      }
      return new Response('blocked in tests', { status: 599 });
    },
  });
  front = await w.mf.getD1Database('FRONT_DB');
  media = await w.mf.getR2Bucket('MEDIA');
  await frontTables();
  for (const id of ['onboarding', 'invite_only_join', 'signin_apple', 'signin_passkeys', 'facebook_email_fallback']) await setModule(id, true);
});
after(() => w?.mf.dispose());

// The main site's own tables (worker/schema.sql and migrations 0006 and 0007 there), as far as they matter here.
const FRONT_CARDS = `create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
  last_name text not null, role text not null, role_other text not null default '', country text not null, state text not null default '',
  city text not null, work_link text not null default '', why_joining text not null default '[]', created_at text not null default '2026-12-18T10:00:00.000Z',
  country_name text not null default '', place_label text not null default '', consent text not null default 'launch-v1', unsubscribed_at text,
  photo_key text, bio text, pronouns text, status text not null default 'new')`;
async function frontTables() {
  await front.prepare(FRONT_CARDS).run();
  await front.prepare('create table signup_kindness_code (email text primary key, version text not null, agreed_at text not null)').run();
}
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
async function photo() {
  const key = `signup/${crypto.randomUUID()}.jpg`;
  await media.put(key, JPEG);
  return key;
}
/** Someone saving the main site's sign-up, the way its own Worker does: one row per email, the newest answers win. */
async function frontSignup(email, { withPhoto = true, kindness = true, city = 'Austin' } = {}) {
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, state, city, photo_key, bio, pronouns)
    values (?1, 'Card', 'Person', 'director', 'United States', 'Texas', ?2, ?3, 'I tell stories.', 'they/them')
    on conflict (email) do update set city = excluded.city, photo_key = coalesce(excluded.photo_key, photo_key)`)
    .bind(email, city, withPhoto ? await photo() : null).run();
  if (kindness) await front.prepare("insert or ignore into signup_kindness_code values (?1, '1', '2026-12-25T10:00:00.000Z')").bind(email).run();
}

const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const codeFor = (email) => /(\d{6})/.exec([...sent].reverse().find((e) => e.to[0].email === email).subject)[1];
// Codes asked for more than an hour ago: the limit per address isn't what these tests are about.
const laterThatDay = () => w.db.prepare("delete from auth_requests where kind = 'code_email'").run();
const askCode = async (email) => assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email }, headers: ip() })).body.result, 'sent');
const accounts = (email) => w.db.prepare('select count(*) as n from profiles where email = ?1').bind(email).first('n');
const fragment = (res) => { assert.ok([302, 303].includes(res.status), `${res.status} ${res.text}`); return new URLSearchParams(new URL(res.headers.get('location')).hash.slice(1)); };
async function member(email) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, ?2, 'Mem Ber', ?3)").bind(id, email, 'm' + id.slice(0, 8)).run();
}
const card = (email, status = 'invited', days = 7) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, status, invite_token, invite_expires_at)
    values (?1, ?2, 'Card', 'Person', 'Director', 'United States', 'Austin', ?3, ?4, ?5)`)
  .bind(crypto.randomUUID(), email, status, status === 'invited' ? Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex') : null,
    status === 'invited' ? new Date(Date.now() + days * 86400e3).toISOString() : null).run();

// Each way in answers { ok, token?, error, reason } for one proven address.
async function byEmail(email, join = false) {
  await laterThatDay();
  await askCode(email);
  const r = await w.call('/auth/email/verify', { method: 'POST', body: { email, code: codeFor(email), ...(join ? { join: true } : {}) }, headers: ip() });
  return { ok: r.body.result === 'ok', token: r.body.token, error: r.body.result ?? r.body.error, reason: r.body.reason ?? null, body: r.body };
}
async function fromFragment(res) {
  const f = fragment(res);
  if (!f.get('ifc_handoff')) return { ok: false, error: f.get('ifc_error'), reason: f.get('ifc_reason'), f };
  const x = await w.call('/auth/exchange', { method: 'POST', body: { code: f.get('ifc_handoff') } });
  return { ok: x.body.result === 'ok', token: x.body.token, error: null, reason: null, f };
}
const start = async (p, back) => {
  const s = await w.call(`/auth/${p}/start?redirect_to=${encodeURIComponent(back)}`, { headers: ip() });
  return { q: new URL(s.headers.get('location')).searchParams, Cookie: s.headers.get('set-cookie').split(';')[0] };
};
const future = () => Math.floor(Date.now() / 1000) + 600;
async function googleRaw(email, join = false) {
  const { q, Cookie } = await start('google', join ? JOIN : BACK);
  claims = { iss: 'https://accounts.google.com', aud: 'g-client', exp: future(), nonce: q.get('nonce'), sub: 'g-' + email, email, email_verified: true, name: 'Goo Gle' };
  return w.call(`/auth/google/callback?state=${q.get('state')}&code=abc`, { headers: { Cookie } });
}
const byGoogle = async (email, join) => fromFragment(await googleRaw(email, join));
async function facebookRaw(me, join = false) {
  const { q, Cookie } = await start('facebook', join ? JOIN : BACK);
  fbMe = me;
  return w.call(`/auth/facebook/callback?state=${q.get('state')}&code=abc`, { headers: { Cookie } });
}
const byFacebook = async (email, join) => fromFragment(await facebookRaw({ id: 'f-' + email, name: 'Face Book', email }, join));
async function byFacebookNoEmail(email, join) {
  const cb = await facebookRaw({ id: 'fn-' + email, name: 'Face Book' }, join);
  const pending = fragment(cb).get('ifc_fb_email');
  if (!pending) return fromFragment(cb); // this Facebook account is already linked
  const Cookie = cb.headers.getSetCookie().find((c) => c.startsWith('__Host-ifc_fb_pending=')).split(';')[0];
  await laterThatDay();
  await askCode(email);
  const r = await w.call('/auth/facebook/email/finish', { method: 'POST', body: { pending, email, code: codeFor(email) }, headers: { ...ip(), Cookie } });
  return { ok: r.body.result === 'ok', token: r.body.token, error: r.body.result ?? r.body.error, reason: r.body.reason ?? null };
}
async function byApple(email, join = false) {
  const { q, Cookie } = await start('apple', join ? JOIN : BACK);
  claims = { iss: 'https://appleid.apple.com', aud: 'apple-client', exp: future(), nonce: q.get('nonce'), sub: 'a-' + email, email, email_verified: 'true' };
  const res = await w.mf.dispatchFetch('https://data.local/auth/apple/callback', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie }, body: new URLSearchParams({ state: q.get('state'), code: 'c' }).toString() });
  return fromFragment({ status: res.status, headers: res.headers, text: '' });
}
const WAYS = { email: byEmail, google: byGoogle, facebook: byFacebook, 'facebook without an email': byFacebookNoEmail, apple: byApple };

/** An unknown passkey, answered by a made-up device. */
async function unknownPasskey() {
  const s = await w.call('/auth/passkey/start', { method: 'POST', body: {}, headers: ip() });
  const cd = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: s.body.challenge, origin: APP, crossOrigin: false }));
  const ad = Uint8Array.from([...(await sha(enc.encode('ifc-staging.pages.dev'))), 5, 0, 0, 0, 1]);
  return w.call('/auth/passkey/finish', { method: 'POST', headers: ip(), body: { credential: { id: b64u(crypto.getRandomValues(new Uint8Array(32))), type: 'public-key',
    response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(new Uint8Array(70)), userHandle: null } } } });
}

test('the migration seeds the three switches off', async () => {
  for (const id of ['signin_to_front_site', 'finish_signup_first', 'approve_after_signup']) assert.equal(await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first('enabled'), 0, id);
});

test('off: a stranger gets today’s answers, with no reason, and the code still works on Join', async () => {
  for (const [way, go] of Object.entries(WAYS)) {
    const email = `off.${way.replaceAll(' ', '')}@example.test`;
    const r = await go(email);
    assert.deepEqual([r.ok, r.error, r.reason], [false, 'no_account', null], way);
    assert.equal(await accounts(email), 0, way);
  }
  assert.deepEqual((await byEmail('off.exact@example.test')).body, { result: 'no_account' });
  assert.deepEqual((await unknownPasskey()).body, { result: 'refused' });
  // Today's dead end, kept while off: Google on Join with no invite answers on the data service's own address.
  const dead = await googleRaw('off.join@example.test', true);
  assert.deepEqual([dead.status, dead.body], [403, { error: 'invite_only' }]);
});

for (const [way, go] of Object.entries(WAYS)) {
  const at = (who) => `${who}.${way.replaceAll(' ', '')}@example.test`;
  test(`on, ${way}: a member signs in, an invited person goes on to Join, everyone else starts at the main site`, async () => {
    await setModule('signin_to_front_site', true);
    await member(at('member'));
    assert.equal((await go(at('member'))).ok, true, 'a member signs in');

    await card(at('invited'));
    const inv = await go(at('invited'));
    assert.deepEqual([inv.ok, inv.error, inv.reason], [false, 'no_account', null], 'invited: on to Join');

    await card(at('asked'), 'new');
    await card(at('late'), 'invited', -1);
    for (const who of ['stranger', 'asked', 'late']) {
      const r = await go(at(who));
      assert.deepEqual([r.ok, r.error, r.reason], [false, 'no_account', 'front_site'], who);
      assert.equal(await accounts(at(who)), 0, who + ': no account made');
    }
  });

  test(`on, ${way}: an invited person joins, and still owes the Kindness Code and the profile steps`, async () => {
    for (const id of ['code_of_conduct', 'kindness_code_v2', 'profile_required']) await setModule(id, true);
    const joined = await go(at('invited'), true);
    assert.equal(joined.ok, true, JSON.stringify(joined));
    const me = { token: joined.token };
    const code = (await w.call('/conduct/status', me)).body;
    assert.deepEqual([code.on, code.version, code.agreed], [true, '2', false], 'the Kindness Code is still to agree');
    assert.equal((await w.call('/onboarding/progress', me)).body.next, 'photo', 'the setup starts at the photo');
    for (const step of ['photo', 'basics', 'roles', 'bio']) {
      const r = await w.call('/onboarding/step', { method: 'POST', ...me, body: { step, skip: true } });
      assert.equal(r.status, 400, step + ' can’t be skipped');
    }
  });
}

test('on: a stranger’s code is used up, and a wrong code never says whether the address was invited', async () => {
  const email = 'spent@example.test';
  const r = await byEmail(email);
  assert.equal(r.reason, 'front_site');
  assert.equal((await w.call('/auth/email/verify', { method: 'POST', body: { email, code: codeFor(email), join: true }, headers: ip() })).body.result, 'expired');
  // An outsider typing two addresses, one invited: the same answers, before and after a wrong code.
  await card('secret.invite@example.test');
  const seen = [];
  for (const e of ['secret.invite@example.test', 'secret.nobody@example.test']) {
    await askCode(e);
    const right = codeFor(e);
    seen.push((await w.call('/auth/email/verify', { method: 'POST', body: { email: e, code: right === '000000' ? '111111' : '000000' }, headers: ip() })).body);
  }
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(seen[0].result, 'wrong_code');
});

test('on: Google, Facebook or Apple on Join with no invite comes back to the app instead of a dead end', async () => {
  for (const [way, go] of [['google', byGoogle], ['facebook', byFacebook], ['apple', byApple]]) {
    const email = `join.${way}@example.test`;
    const r = await go(email, true);
    assert.deepEqual([r.ok, r.error, r.reason], [false, 'invite_only', 'front_site'], way);
    assert.equal(await accounts(email), 0, way);
  }
});

test('on: Apple’s Hide My Email gets the offer instead of being sent away, from Sign in and from Join', async () => {
  for (const join of [false, true]) {
    const r = await byApple(`hidden${join ? 1 : 0}@privaterelay.appleid.com`, join);
    assert.deepEqual([r.ok, r.error, r.reason], [false, join ? 'invite_only' : 'no_account', 'front_site_ask']);
  }
});

test('on: Join makes no account without an invite, even while joining is open to everyone', async () => {
  await setModule('invite_only_join', false);
  await setModule('open_join', true);
  const email = 'open.join@example.test';
  const r = await byEmail(email, true);
  assert.deepEqual([r.ok, r.error, r.reason], [false, 'invite_only', 'front_site']);
  assert.equal(await accounts(email), 0);
  await card('open.card@example.test');
  assert.equal((await byEmail('open.card@example.test', true)).ok, true, 'an invited person still joins');
  await setModule('signin_to_front_site', false);
  assert.equal((await byEmail(email, true)).ok, true, 'off: open to everyone, as before');
  await setModule('signin_to_front_site', true);
  await setModule('invite_only_join', true);
});

test('on: an unknown passkey says so; a bad answer for any other reason doesn’t', async () => {
  assert.deepEqual((await unknownPasskey()).body, { result: 'refused', reason: 'front_site' });
  const bad = await w.call('/auth/passkey/finish', { method: 'POST', headers: ip(), body: { credential: { id: 'x', type: 'public-key', response: {} } } });
  assert.deepEqual(bad.body, { result: 'refused' });
});

test('on but Onboarding off: as before', async () => {
  await setModule('onboarding', false);
  const r = await byEmail('gate@example.test');
  assert.deepEqual([r.error, r.reason], ['no_account', null]);
  await setModule('onboarding', true);
});

// ---- finish_signup_first ----

const profile = (email) => w.db.prepare('select * from profiles where email = ?1').bind(email).first();
const cardRow = (email) => w.db.prepare('select * from onboarding_signups where email = ?1').bind(email).first();
const finishOn = async () => { for (const id of ['signin_to_front_site', 'finish_signup_first', 'front_door_v2', 'code_of_conduct', 'kindness_code_v2', 'profile_required']) await setModule(id, true); };

test('finish off: an invited person who never touched the main site joins, as before', async () => {
  await setModule('signin_to_front_site', true);
  await card('early@example.test');
  assert.equal((await byEmail('early@example.test', true)).ok, true);
  assert.equal((await cardRow('early@example.test')).status, 'invited', 'and nothing touches their card');
});

for (const [way, go] of Object.entries(WAYS)) {
  const at = (who) => `${who}.f.${way.replaceAll(' ', '')}@example.test`;
  test(`finish on, ${way}: invited, sent to finish, finishes, comes back and joins, with nothing asked twice`, async () => {
    await finishOn();
    const email = at('loop');
    // Their card was copied here once, before they had a photo or the Kindness Code: that copy never updates.
    await frontSignup(email, { withPhoto: false, kindness: false });
    await card(email);
    for (const join of [false, true]) {
      const r = await go(email, join);
      assert.deepEqual([r.ok, r.reason], [false, 'finish_signup'], 'join ' + join);
      assert.equal(await accounts(email), 0, 'no account before the sign-up is done');
    }
    // The photo alone isn't enough; the photo and the Kindness Code are.
    await frontSignup(email, { kindness: false });
    assert.equal((await go(email, true)).reason, 'finish_signup');
    await frontSignup(email);
    const onSignIn = await go(email);
    assert.deepEqual([onSignIn.error, onSignIn.reason], ['no_account', null], 'Sign in: on to Join, no reason');
    const joined = await go(email, true);
    assert.equal(joined.ok, true, JSON.stringify(joined));
    // What they gave the main site is on their profile, though the community's copy of the card had none of it.
    const p = await profile(email);
    assert.ok(JSON.parse(p.avatar).path.startsWith('profile/' + p.id), 'the photo');
    assert.deepEqual([p.bio, p.pronouns], ['I tell stories.', 'they/them']);
    const c = await cardRow(email);
    assert.deepEqual([c.status, c.profile_id, c.invite_token], ['joined', p.id, null]);
    assert.notEqual((await w.call('/onboarding/progress', { token: joined.token })).body.next, 'photo', 'the photo isn’t asked again');
    assert.equal((await go(email)).ok, true, 'and from now on they just sign in');
  });

  test(`finish on, ${way}: someone added in Admin finishes the main site first, then signs in; members are untouched`, async () => {
    await finishOn();
    const boss = await admin();
    const role = await w.db.prepare('select id from roles where active = 1 order by id limit 1').first('id') ?? await makeRole();
    const email = at('added');
    const made = await w.call('/admin/members', { method: 'POST', token: boss, body: { email, displayName: 'Added Person', roleIds: [role], tier: 'community' } });
    assert.equal(made.status, 200, made.text);
    const no = await go(email);
    assert.deepEqual([no.ok, no.error, no.reason], [false, 'invite_only', 'finish_signup']);
    assert.equal(await w.db.prepare('select count(*) as n from auth_identities where profile_id = ?1').bind(made.body.member.id).first('n'), 0);
    await frontSignup(email);
    const yes = await go(email);
    assert.equal(yes.ok, true, JSON.stringify(yes));
    const p = await profile(email);
    assert.equal(p.display_name, 'Added Person', 'the name he typed stays');
    assert.equal(p.bio, 'I tell stories.');
    assert.equal((await cardRow(email)).status, 'joined', 'their main site card is theirs now');
    await front.prepare('delete from onboarding_signups where email = ?1').bind(email).run();
    assert.equal((await go(email)).ok, true, 'later sign-ins never check again');

    await member(at('old'));
    assert.equal((await go(at('old'))).ok, true, 'a member with nothing on the main site signs in');
  });
}

let bossToken;
async function makeRole() {
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id, aliases, active, custom) values ('director', 'Director', 'crew', '[]', 1, 0)").run();
  return 'director';
}
async function admin() {
  if (bossToken) return bossToken;
  await member('boss@example.test');
  await w.db.prepare("update profiles set platform_role = 'super_admin' where email = 'boss@example.test'").run();
  bossToken = (await byEmail('boss@example.test')).token;
  return bossToken;
}

test('finish on: the invite link says so, only to whoever holds it, and claiming with it after joining still answers yes', async () => {
  await finishOn();
  const email = 'link@example.test';
  await card(email);
  const invite = (await cardRow(email)).invite_token;
  const preview = async () => (await w.call('/onboarding/invite-preview', { method: 'POST', body: { token: invite }, headers: ip() })).body;
  assert.deepEqual(await preview(), { email, firstName: 'Card', lastName: 'Person', finishSignup: true });
  await frontSignup(email);
  assert.deepEqual(await preview(), { email, firstName: 'Card', lastName: 'Person' });
  const { token } = await byEmail(email, true);
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token, body: { invite } })).body, true);
  await setModule('finish_signup_first', false);
  await card('link2@example.test');
  const other = (await cardRow('link2@example.test')).invite_token;
  assert.equal((await w.call('/onboarding/invite-preview', { method: 'POST', body: { token: other }, headers: ip() })).body.finishSignup, undefined, 'off: as before');
});

test('finish on: the emailed link of someone added in Admin waits for the main site too, and still works afterwards', async () => {
  await finishOn();
  const boss = await admin();
  const role = await w.db.prepare('select id from roles where active = 1 order by id limit 1').first('id') ?? await makeRole();
  const email = 'emailed.link@example.test';
  const made = await w.call('/admin/members', { method: 'POST', token: boss, body: { email, displayName: 'Emailed Link', roleIds: [role], tier: 'community' } });
  const code = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await w.db.prepare('update member_invites set token_hash = ?2 where profile_id = ?1').bind(made.body.member.id, Buffer.from(await sha(enc.encode(code))).toString('hex')).run();
  const open = () => w.call('/member-invites/accept', { method: 'POST', body: { code } });
  const no = await open();
  assert.deepEqual([no.status, no.body.reason, no.body.token], [403, 'finish_signup', undefined]);
  await frontSignup(email);
  const yes = await open();
  assert.equal(yes.body.result, 'ok', yes.text);
  assert.equal((await profile(email)).bio, 'I tell stories.');
  await front.prepare('delete from onboarding_signups where email = ?1').bind(email).run();
  assert.equal((await byEmail(email)).ok, true, 'once in, never checked again');
});

test('finish on while joining is open to everyone: an invited person still finishes first; nobody else is held up', async () => {
  await finishOn();
  await setModule('signin_to_front_site', false);
  await setModule('invite_only_join', false);
  await setModule('open_join', true);
  await card('open.invited@example.test');
  assert.deepEqual([(await byEmail('open.invited@example.test', true)).reason, await accounts('open.invited@example.test')], ['finish_signup', 0]);
  assert.equal((await byEmail('open.other@example.test', true)).ok, true);
  await setModule('invite_only_join', true);
});

test('finish on: a wrong code says the same for an invited address as for any other', async () => {
  await finishOn();
  await card('quiet@example.test');
  const seen = [];
  for (const e of ['quiet@example.test', 'nobody.quiet@example.test']) {
    await askCode(e);
    seen.push((await w.call('/auth/email/verify', { method: 'POST', body: { email: e, code: codeFor(e) === '000000' ? '111111' : '000000' }, headers: ip() })).body);
  }
  assert.deepEqual(seen[0], seen[1]);
});

test('finish on: a photo already on the community’s card counts, and one the main site gets later never replaces it', async () => {
  await finishOn();
  const email = 'kept@example.test';
  await card(email);
  const mine = await photo();
  await w.db.prepare('update onboarding_signups set photo_key = ?2, bio = ?3 where email = ?1').bind(email, mine, 'Mine.').run();
  await frontSignup(email);
  assert.equal((await byEmail(email, true)).ok, true);
  assert.equal((await profile(email)).bio, 'Mine.');
  assert.equal(await media.get(mine), null, 'the card’s own photo is the one that moved');
});

// ---- approve_after_signup ----

const approveOn = async () => { await finishOn(); await setModule('approve_after_signup', true); };
const add = async (email) => {
  const role = await w.db.prepare('select id from roles where active = 1 order by id limit 1').first('id') ?? await makeRole();
  const made = await w.call('/admin/members', { method: 'POST', token: await admin(), body: { email, displayName: 'Added Person', roleIds: [role], tier: 'community' } });
  assert.equal(made.status, 200, made.text);
  return made.body.member.id;
};
const approve = async (email, token) => w.call('/admin/onboarding/approve', { method: 'POST', token: token ?? await admin(), body: { signupId: (await cardRow(email)).id } });
const listed = async (email) => (await w.call('/admin/onboarding', { token: await admin() })).body.cards.find((c) => c.email === email);
const notices = async (detail) => w.db.prepare("select count(*) as n from notifications where kind = 'member_ready' and detail = ?1").bind(detail).first('n');
const mailTo = (email) => sent.filter((m) => m.to[0].email === email && !/sign-in code/.test(m.subject));
const named = (email, last) => w.db.prepare('update onboarding_signups set last_name = ?2 where email = ?1').bind(email, last).run();

test('finish on: an added member who has signed in stays one, whatever sign-in methods they have today', async () => {
  await finishOn();
  const email = 'changes@example.test', moved = 'changed@example.test';
  const id = await add(email);
  await frontSignup(email);
  assert.equal((await byEmail(email)).ok, true);
  const r = await w.call(`/admin/members/${id}/sign-in`, { method: 'POST', token: await admin(), body: { kind: 'email', email: moved } });
  assert.equal(r.status, 200, r.text);
  for (const go of [byEmail, byGoogle]) assert.equal((await go(moved)).ok, true, 'signs in at the new address, with nothing on the main site under it');
  // Google alone, then disconnected.
  const g = 'google.only@example.test';
  const gid = await add(g);
  await frontSignup(g);
  assert.equal((await byGoogle(g)).ok, true);
  await front.prepare('delete from onboarding_signups where email = ?1').bind(g).run();
  await w.db.prepare('delete from auth_identities where profile_id = ?1').bind(gid).run();
  assert.equal((await byEmail(g)).ok, true);
  // And a new address before the first sign-in still finishes first.
  const nid = await add('not.yet@example.test');
  await w.call(`/admin/members/${nid}/sign-in`, { method: 'POST', token: await admin(), body: { kind: 'email', email: 'not.yet2@example.test' } });
  assert.equal((await byEmail('not.yet2@example.test')).reason, 'finish_signup');
});

test('approve off: a finished sign-up is enough, the list says nothing of it, and Approve answers as switched off', async () => {
  await finishOn();
  await setModule('approve_after_signup', false);
  const email = 'noapprove@example.test';
  await card(email);
  await frontSignup(email);
  assert.equal('approval' in (await listed(email)), false);
  assert.equal((await approve(email)).status, 404);
  assert.equal((await byEmail(email, true)).ok, true);
  const c = await cardRow(email);
  assert.deepEqual([c.approval_asked_at, c.approved_at, c.approved_by], [null, null, null]);
});

test('approve on without finish_signup_first does nothing', async () => {
  await approveOn();
  await setModule('finish_signup_first', false);
  await card('alone@example.test');
  assert.equal((await byEmail('alone@example.test', true)).ok, true);
});

for (const [way, go] of Object.entries(WAYS)) {
  test(`approve on, ${way}: finish, wait, the OK, then the account; asked and emailed once`, async () => {
    await approveOn();
    const key = way.replaceAll(' ', '');
    const email = `ok.${key}@example.test`;
    await card(email);
    await named(email, key);
    assert.equal((await go(email, true)).reason, 'finish_signup', 'the sign-up comes first');
    assert.equal(await notices(`Card ${key}`), 0);
    assert.equal((await approve(email)).status, 409, 'not before it is finished');
    await frontSignup(email);
    for (const join of [false, true, true]) {
      const r = await go(email, join);
      assert.deepEqual([r.ok, r.error, r.reason], [false, join ? 'invite_only' : 'no_account', 'awaiting_approval']);
    }
    assert.equal(await accounts(email), 0);
    assert.equal(await notices(`Card ${key}`), 1, 'one notification, however often they try');
    const c = await listed(email);
    assert.deepEqual([c.approval, c.has_photo, c.bio], ['waiting', true, 'I tell stories.'], 'the photo from the main site is on the card');
    for (const k of ['approval_asked_at', 'approved_at', 'approved_by', 'photo_key', 'invite_token']) assert.equal(k in c, false, k);
    const ok = await approve(email);
    assert.deepEqual(ok.body, { ok: true, emailed: true }, ok.text);
    assert.equal((await approve(email)).status, 409, 'once');
    assert.equal(mailTo(email).length, 1);
    assert.match(mailTo(email)[0].subject, /approved/);
    assert.ok(mailTo(email)[0].textContent.includes('/join?invite=' + (await cardRow(email)).invite_token));
    assert.equal((await listed(email)).approval, 'approved');
    const yes = await go(email, true);
    assert.equal(yes.ok, true, JSON.stringify(yes));
    assert.equal((await profile(email)).bio, 'I tell stories.');
    assert.equal((await go(email)).ok, true, 'and from now on they just sign in');
  });
}

test('approve on: someone added in Admin waits too, by code and by the emailed link, and members are untouched', async () => {
  await approveOn();
  const email = 'added.ok@example.test';
  const id = await add(email);
  const code = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await w.db.prepare('update member_invites set token_hash = ?2 where profile_id = ?1').bind(id, Buffer.from(await sha(enc.encode(code))).toString('hex')).run();
  const open = () => w.call('/member-invites/accept', { method: 'POST', body: { code } });
  assert.equal((await open()).body.reason, 'finish_signup');
  await frontSignup(email);
  const no = await open();
  assert.deepEqual([no.status, no.body.reason, no.body.token], [403, 'awaiting_approval', undefined]);
  assert.match(no.body.errors[0], /complete/);
  assert.equal((await byEmail(email)).reason, 'awaiting_approval');
  assert.equal((await listed(email)).approval, 'waiting', 'their main site card came over for the OK');
  assert.equal((await approve(email)).body.ok, true);
  assert.equal((await open()).body.result, 'ok');
  await member('longtime@example.test');
  assert.equal((await byEmail('longtime@example.test')).ok, true);
});

test('approve on: the 10-minute job puts forward whoever finished and never came back, once', async () => {
  await approveOn();
  const email = 'job@example.test';
  await card(email); await named(email, 'Job');
  await card('job.not@example.test'); await named('job.not@example.test', 'Jobnot');
  await card('job.late@example.test', 'invited', -1); await named('job.late@example.test', 'Joblate');
  await frontSignup(email);
  await frontSignup('job.late@example.test');
  const run = async () => { const r = await w.call('/senders/run', { method: 'POST', token: await admin(), body: { cron: '*/10 * * * *' } }); assert.equal(r.status, 200, r.text); };
  await run();
  await run();
  assert.deepEqual([await notices('Card Job'), await notices('Card Jobnot'), await notices('Card Joblate')], [1, 0, 0]);
  assert.equal((await listed(email)).approval, 'waiting');
});

test('approve on: the invite link says they wait; Invite is the OK only on a card that already shows the photo', async () => {
  await approveOn();
  const invite = async (email) => w.call('/admin/onboarding/invite', { method: 'POST', token: await admin(), body: { signupId: (await cardRow(email)).id } });
  const email = 'pressed@example.test';
  await card(email, 'new');
  assert.equal((await invite(email)).status, 200);
  assert.equal((await cardRow(email)).approved_at, null, 'nothing to see yet, so no OK');
  await frontSignup(email);
  const token = (await cardRow(email)).invite_token;
  assert.deepEqual((await w.call('/onboarding/invite-preview', { method: 'POST', body: { token }, headers: ip() })).body, { email, firstName: 'Card', lastName: 'Person', awaitingApproval: true });
  await w.db.prepare('update onboarding_signups set send_claimed_at = null where email = ?1').bind(email).run();
  // The preview put them forward, so the photo is on the card now.
  const r = await invite(email);
  assert.equal(r.status, 200, r.text);
  for (const k of ['approval_asked_at', 'approved_at', 'approved_by']) assert.equal(k in r.body.signup, false, k);
  assert.ok((await cardRow(email)).approved_at);
  assert.equal((await byEmail(email, true)).ok, true);
  // A request that came with everything, invited in one press.
  const all = 'all.at.once@example.test';
  await frontSignup(all);
  await card(all, 'new');
  await w.db.prepare('update onboarding_signups set photo_key = ?2 where email = ?1').bind(all, await photo()).run();
  assert.equal((await invite(all)).status, 200);
  assert.equal((await byEmail(all, true)).ok, true, 'no second OK');
  // The same through Bulk invite.
  await setModule('admin_card_v2', true);
  const [full, bare] = ['bulk.full@example.test', 'bulk.bare@example.test'];
  await frontSignup(full);
  for (const e of [full, bare]) await card(e, 'new');
  await w.db.prepare('update onboarding_signups set photo_key = ?2 where email = ?1').bind(full, await photo()).run();
  const bulk = await w.call('/admin/onboarding/bulk-invite', { method: 'POST', token: await admin(), body: { signupIds: [(await cardRow(full)).id, (await cardRow(bare)).id] } });
  assert.equal(bulk.body.sent?.length, 2, bulk.text);
  assert.deepEqual([Boolean((await cardRow(full)).approved_at), (await cardRow(bare)).approved_at], [true, null]);
  await setModule('admin_card_v2', false);
});

test('approve on: only the Super Admin approves, and not a joined, archived, suspended or unknown card', async () => {
  await approveOn();
  const email = 'rules@example.test';
  await card(email); await frontSignup(email);
  await member('plain@example.test');
  const plain = (await byEmail('plain@example.test')).token;
  assert.equal((await approve(email, plain)).status, 403);
  assert.ok([401, 403].includes((await w.call('/admin/onboarding/approve', { method: 'POST', body: { signupId: (await cardRow(email)).id } })).status));
  for (const signupId of [crypto.randomUUID(), 'x', null, { a: 1 }]) assert.equal((await w.call('/admin/onboarding/approve', { method: 'POST', token: await admin(), body: { signupId } })).status, 400);
  const set = (q) => w.db.prepare(`update onboarding_signups set ${q} where email = ?1`).bind(email).run();
  await set("archived_at = '2026-12-31T00:00:00.000Z'");
  assert.equal((await approve(email)).status, 409);
  assert.equal((await byEmail(email, true)).reason, 'awaiting_approval');
  assert.equal((await cardRow(email)).approval_asked_at, null, 'an archived card is not put forward');
  await set("archived_at = null, status = 'joined'");
  assert.equal((await approve(email)).status, 409);
});

test('approve on: the OK stands when the email can’t go, and it says so', async () => {
  await approveOn();
  const email = 'nomail@example.test';
  await card(email); await frontSignup(email);
  await w.db.prepare("insert into newsletter_daily (day, invites) values (?1, 400) on conflict (day) do update set invites = invites + 400")
    .bind(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())).run();
  assert.deepEqual((await approve(email)).body, { ok: true, emailed: false });
  await w.db.prepare('update newsletter_daily set invites = invites - 400').run();
  assert.equal(mailTo(email).length, 0);
  assert.equal((await byEmail(email, true)).ok, true);
});

test('approve on, main site database unreadable: whoever isn’t approved yet waits, and whoever is joins', async () => {
  await approveOn();
  for (const e of ['held@example.test', 'cleared@example.test']) { await card(e); await frontSignup(e); }
  assert.equal((await approve('cleared@example.test')).body.ok, true);
  await front.prepare('drop table signup_kindness_code').run();
  await front.prepare('drop table onboarding_signups').run();
  assert.equal((await byEmail('held@example.test', true)).reason, 'awaiting_approval');
  assert.equal((await cardRow('held@example.test')).approval_asked_at, null, 'not put forward unchecked');
  assert.equal((await approve('held@example.test')).status, 503);
  assert.equal((await byEmail('cleared@example.test', true)).ok, true);
  await frontTables();
  await setModule('approve_after_signup', false);
});

test('finish on, main site database unreadable: nobody he invited is stopped', async () => {
  await finishOn();
  await front.prepare('drop table signup_kindness_code').run();
  await front.prepare('drop table onboarding_signups').run();
  await card('hiccup@example.test');
  const r = await byEmail('hiccup@example.test', true);
  assert.equal(r.ok, true);
  assert.equal((await w.call('/conduct/status', { token: r.token })).body.agreed, false, 'the community’s own steps still come first');
  await frontTables();
});
