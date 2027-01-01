// Fixes from the security review of 2026-11-20 (scratchpad/security-review.md): what visitors read of a profile, login
// CSRF on Google and Facebook, the sign-in code caps and the "I'm human" check, the onboarding card's check, hidden
// locations in search, demo and AI accounts never signing in, changing a member's sign-in email, and malformed paths.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { keyedHash } from '../src/auth/crypto.js';

const SECRET = 'test-secret-that-is-long-enough-0123456789';
const APP = 'https://ifc-staging.pages.dev';
let w;
let n = 0;
let ipN = 0;
const sent = [];
const google = { claims: null };
let fbMe = null;
const siteverify = [];

const ip = () => ({ 'cf-connecting-ip': `198.51.100.${++ipN % 250}` });
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const cookieOf = (res) => ({ Cookie: res.headers.get('set-cookie').split(';')[0] });

async function person({ handle, role = 'member', email, visible = 'members', showLocation = 1, extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'sec' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'sec' + n + 'p';
  await w.db.batch([
    w.db.prepare(`insert into profiles (id, email, display_name, handle, platform_role, location, bio, links, portfolio, tier, onboarding_done)
      values (?1, ?2, ?3, ?4, ?5, 'Brooklyn, NY', 'Private bio text', ?6, ?7, 'talent', '["basics"]')`)
      .bind(id, email ?? `${handle}@example.test`, 'Test ' + handle, handle, role, JSON.stringify([{ url: 'https://private.example/me' }]), JSON.stringify({ reel: 'secret' })),
    w.db.prepare('insert into account_settings (profile_id, profile_visible_to, show_location) values (?1, ?2, ?3)').bind(id, visible, showLocation),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle, email: email ?? `${handle}@example.test` };
}
const get = (who, path, headers = {}) => w.call(path, { token: who?.token, headers });
const post = (who, path, body = {}, headers = {}) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();
const codeFor = (email) => { const m = [...sent].reverse().find((e) => e.to[0].email === email); return m && /(\d{6})/.exec(m.subject)[1]; };
const sentTo = (email) => sent.filter((e) => e.to[0].email === email).length;

let admin; let mod;

before(async () => {
  w = await startWorker({
    bindings: {
      AUTH_SECRET: SECRET, BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', EMAIL_CODES_PER_DAY: '3',
      GOOGLE_CLIENT_ID: 'gcid', GOOGLE_CLIENT_SECRET: 'gsecret', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
      FACEBOOK_APP_ID: 'fb-app', FACEBOOK_APP_SECRET: 'fb-secret',
      TURNSTILE_SITE_KEY: '0x' + 'a'.repeat(20), TURNSTILE_SECRET_KEY: '0x' + 'b'.repeat(20), APP_ORIGIN: APP,
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{}', { status: 201 }); }
      if (u.hostname === 'oauth2.googleapis.com') return Response.json({ id_token: `x.${b64url(google.claims)}.y` });
      if (u.hostname === 'graph.facebook.com') {
        if (u.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fb-token' });
        if (u.pathname.endsWith('/me')) return Response.json(fbMe);
      }
      if (u.hostname === 'challenges.cloudflare.com') {
        const form = new URLSearchParams(await req.text());
        siteverify.push(form.get('response'));
        const action = { 'good-token-123456': 'signin', 'good-onboard-123456': 'onboarding' }[form.get('response')];
        return Response.json(action ? { success: true, action, hostname: 'ifc-staging.pages.dev' } : { success: false, 'error-codes': ['invalid-input-response'] });
      }
      return new Response('blocked', { status: 599 });
    },
  });
  admin = await person({ handle: 'secadmin', role: 'super_admin' });
  mod = await person({ handle: 'secmod', role: 'moderator' });
});
after(async () => { await w?.mf.dispose(); });

// 1. Profiles -------------------------------------------------------------------------------------------------------

const CARD = ['ai_tag', 'avatar', 'display_name', 'handle', 'id', 'is_ai', 'is_demo', 'platform_role', 'profile_roles'];
const OWN = ['tier', 'onboarding_done', 'onboarding_skipped', 'onboarding_finished_at', 'deleted_at', 'trashed_at', 'trashed_by'];

test('GET /profiles/:id: a visitor gets only the card of a members-only profile, as profile_page gives', async () => {
  const ana = await person({ handle: 'secana' });
  const r = await get(null, `/profiles/${ana.id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), CARD);
  assert.equal(r.body.handle, 'secana');
  assert.equal(r.body.is_ai, false);
  const page = await get(null, '/profile-page/secana');
  assert.equal(page.body.full, false);
  for (const k of ['bio', 'links', 'portfolio', 'location', 'banner', 'pronouns', 'skills']) assert.ok(!(k in r.body), k);
  assert.equal(page.body.profile.is_ai, false);
});

test('GET /profile-page/:handle: a visitor sees the AI label on a members-only AI account, and nothing more than the card', async () => {
  await person({ handle: 'secbot', extra: { is_ai: 1, ai_tag: 1 } });
  const page = (await get(null, '/profile-page/secbot')).body;
  assert.equal(page.full, false);
  assert.deepEqual(Object.keys(page.profile).sort(), ['ai_tag', 'avatar', 'display_name', 'handle', 'id', 'is_ai', 'is_demo', 'platform_role', 'profile_roles']);
  assert.equal(page.profile.is_ai, true);
  assert.equal(page.profile.ai_tag, true);
  assert.equal(page.profile.is_demo, false);
});

test('GET /profile-page/:handle: a visitor’s card of a sample AI profile says it is a sample, so the app keeps it on its own page', async () => {
  await person({ handle: 'secsample', extra: { is_ai: 1, ai_tag: 1, is_demo: 1 } });
  await setModule('demo_content', true);
  const page = (await get(null, '/profile-page/secsample')).body;
  await setModule('demo_content', false);
  assert.equal(page.full, false);
  // Without is_demo the app reads it as a community guide and sends the visitor to the members-only guide page.
  assert.deepEqual([page.profile.is_ai, page.profile.ai_tag, page.profile.is_demo], [true, true, true]);
});

test('GET /profiles/:id: a public profile reaches visitors, without the account’s own bookkeeping', async () => {
  const pub = await person({ handle: 'secpublic', visible: 'everyone' });
  const r = await get(null, `/profiles/${pub.id}`);
  assert.equal(r.body.bio, 'Private bio text');
  assert.deepEqual(r.body.links, [{ url: 'https://private.example/me' }]);
  assert.equal(r.body.location, '', 'visitors never see a location');
  for (const k of OWN) assert.ok(!(k in r.body), k);
});

test('GET /profiles/:id: other members see the profile but not tier, onboarding, deletion or trash marks; the member and staff see all', async () => {
  const ana = await person({ handle: 'secana2' });
  const ben = await person({ handle: 'secben2' });
  const other = (await get(ben, `/profiles/${ana.id}`)).body;
  assert.equal(other.bio, 'Private bio text');
  assert.equal(other.location, 'Brooklyn, NY');
  for (const k of OWN) assert.ok(!(k in other), k);
  const own = (await get(ana, `/profiles/${ana.id}`)).body;
  assert.equal(own.tier, 'talent');
  assert.deepEqual(own.onboarding_done, ['basics']);
  assert.ok('deleted_at' in own && 'trashed_by' in own);
  for (const staff of [mod, admin]) {
    const s = (await get(staff, `/profiles/${ana.id}`)).body;
    assert.equal(s.tier, 'talent');
    assert.ok('onboarding_skipped' in s);
  }
});

test('/translate: a visitor gets no saved copy of a members-only bio, but does of a public one', async () => {
  const hidden = await person({ handle: 'sectrhide' });
  const shown = await person({ handle: 'sectrshow', visible: 'everyone' });
  for (const p of [hidden, shown]) {
    await w.db.prepare("insert into content_translations (kind, item_id, field, lang, source_lang, body) values ('profile', ?1, 'bio', 'es', 'en', 'Biografía privada')").bind(p.id).run();
  }
  const item = (p) => ({ kind: 'profile', id: p.id, field: 'bio' });
  const r = await post(null, '/translate', { to: 'es', items: [item(hidden), item(shown)] });
  assert.deepEqual(r.body.items.map((x) => x.status), ['unavailable', 'ok']);
  assert.equal(r.body.items[1].text, 'Biografía privada');
});

// 2. Login CSRF -------------------------------------------------------------------------------------------------------

test('Google: /start sets a short-lived HttpOnly, Secure, SameSite=Lax cookie; /callback needs it and then clears it', async () => {
  const start = await get(null, '/auth/google/start?redirect_to=' + encodeURIComponent(APP + '/?join=1'), ip());
  assert.equal(start.status, 302);
  const set = start.headers.get('set-cookie');
  assert.match(set, /^__Host-ifc_oauth_google=[A-Za-z0-9_-]{40,64};/);
  for (const part of ['Max-Age=600', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(set.includes(part), part);
  const g = new URL(start.headers.get('location'));
  const state = g.searchParams.get('state');
  google.claims = { iss: 'https://accounts.google.com', aud: 'gcid', exp: Math.floor(Date.now() / 1000) + 600, nonce: g.searchParams.get('nonce'),
    sub: 'g-sec-1', email: 'attacker@example.test', email_verified: true, name: 'Attacker' };
  // The link opened in another browser (no cookie, or someone else's) finds nothing: the expired page, no hand-off.
  const none = await get(null, `/auth/google/callback?state=${state}&code=c`);
  assert.equal(none.status, 400);
  assert.match(none.text, /This sign-in link has expired/);
  const other = await get(null, `/auth/google/callback?state=${state}&code=c`, { Cookie: '__Host-ifc_oauth_google=' + 'x'.repeat(43) });
  assert.equal(other.status, 400);
  // The browser that started it still finishes (the failed tries didn't use the state up), and the cookie is cleared.
  const ok = await get(null, `/auth/google/callback?state=${state}&code=c`, cookieOf(start));
  assert.equal(ok.status, 302);
  assert.match(ok.headers.get('location'), /#ifc_handoff=/);
  assert.match(ok.headers.get('set-cookie'), /^__Host-ifc_oauth_google=; Max-Age=0;/);
  // The cookie for Google doesn't finish a Facebook sign-in.
  assert.equal((await get(null, `/auth/facebook/callback?state=${state}&code=c`, { Cookie: cookieOf(start).Cookie.replace('google', 'facebook') })).status, 400);
});

test('Facebook: the callback needs the cookie from the same browser too', async () => {
  const start = await get(null, '/auth/facebook/start?redirect_to=' + encodeURIComponent(APP + '/?join=1'), ip());
  assert.match(start.headers.get('set-cookie'), /^__Host-ifc_oauth_facebook=.+HttpOnly; Secure; SameSite=Lax$/);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  fbMe = { id: 'fb-sec-1', name: 'Fay Book', email: 'fay@example.test' };
  assert.equal((await get(null, `/auth/facebook/callback?state=${state}&code=x`)).status, 400);
  const ok = await get(null, `/auth/facebook/callback?state=${state}&code=x`, cookieOf(start));
  assert.match(ok.headers.get('location'), /#ifc_handoff=/);
  assert.match(ok.headers.get('set-cookie'), /Max-Age=0/);
});

// 3. Sign-in codes ----------------------------------------------------------------------------------------------------

const startCode = (email, extra = {}) => post(null, '/auth/email/start', { email, ...extra }, ip());

test('the daily cap counts only addresses that aren’t members yet, and never refuses a member', async () => {
  await w.db.prepare('delete from email_codes').run();
  const member = await person({ handle: 'seccapmember' });
  // Members' codes don't use up the cap (3 in this test).
  for (let i = 0; i < 3; i++) assert.equal((await startCode(member.email)).body.result, 'sent');
  for (let i = 0; i < 3; i++) assert.equal((await startCode(`stranger${i}@example.test`)).body.result, 'sent', 'strangers still have the whole cap');
  const busy = await startCode('stranger9@example.test');
  assert.deepEqual([busy.status, busy.body.result], [503, 'busy']);
  // Strangers used it up; the member still gets in.
  const before = sentTo(member.email);
  assert.equal((await startCode(member.email)).body.result, 'sent');
  assert.equal(sentTo(member.email), before + 1);
  await w.db.prepare('delete from email_codes').run();
});

test('each address: 10 codes a day (on top of 5 an hour), from any connection', async () => {
  const email = 'secdaily@example.test';
  const key = await keyedHash(SECRET, 'email', email);
  const twoHoursAgo = new Date(Date.now() - 2 * 3600e3).toISOString();
  for (let i = 0; i < 9; i++) await w.db.prepare("insert into auth_requests (kind, key_hash, created_at) values ('code_email', ?1, ?2)").bind(key, twoHoursAgo).run();
  assert.equal((await startCode(email)).body.result, 'sent', 'the 10th of the day');
  const r = await startCode(email);
  assert.deepEqual([r.status, r.body.result], [429, 'slow_down'], 'the 11th, though the hour has room');
  await w.db.prepare('delete from email_codes').run();
});

test('each address: 20 wrong tries a day across all its codes, from any connection', async () => {
  const member = await person({ handle: 'secwrong' });
  const now = new Date().toISOString();
  // Four earlier codes with 5 wrong tries each.
  for (let i = 0; i < 4; i++) await w.db.prepare('insert into email_codes (email, code_hash, attempts, expires_at, created_at) values (?1, ?2, 5, ?3, ?3)').bind(member.email, 'x', now).run();
  await startCode(member.email);
  const code = codeFor(member.email);
  const v = await post(null, '/auth/email/verify', { join: true, email: member.email, code }, ip());
  assert.deepEqual([v.status, v.body.result], [429, 'slow_down'], 'even the right code waits a day');
  // With 19, the next try still counts.
  await w.db.prepare('update email_codes set attempts = 4 where id = (select min(id) from email_codes where email = ?1)').bind(member.email).run();
  const ok = await post(null, '/auth/email/verify', { join: true, email: member.email, code }, ip());
  assert.equal(ok.body.result, 'ok');
  await w.db.prepare('delete from email_codes').run();
});

test('Turnstile on: an address that isn’t a member’s needs a passed check; a member’s still gets its code, with the same answer', async () => {
  await setModule('turnstile', true);
  try {
    const stranger = 'secnewbie@example.test';
    const none = await startCode(stranger);
    assert.deepEqual([none.status, none.body], [400, { result: 'human_check', error: 'Finish the quick “I’m human” check first.' }]);
    assert.equal(sentTo(stranger), 0);
    const bad = await startCode(stranger, { token: 'bad-token-123456' });
    assert.deepEqual([bad.status, bad.body], [403, { result: 'human_check', error: 'The check didn’t pass. Let it run again, then try again.' }]);
    assert.equal(sentTo(stranger), 0);
    const good = await startCode(stranger, { token: 'good-token-123456' });
    assert.deepEqual(good.body, { result: 'sent' });
    assert.equal(sentTo(stranger), 1);
    assert.ok(siteverify.includes('good-token-123456'));
    // A token made for another form (the onboarding card) doesn't pass for sign-in.
    assert.equal((await startCode(stranger, { token: 'good-onboard-123456' })).status, 403);
    // A member without a token: the code still goes out, and the answer is the same as a stranger's.
    const member = await person({ handle: 'secturnmember' });
    const m = await startCode(member.email);
    assert.deepEqual([m.status, m.body], [none.status, none.body]);
    assert.equal(sentTo(member.email), 1);
    assert.deepEqual((await startCode(member.email, { token: 'good-token-123456' })).body, { result: 'sent' });
  } finally { await setModule('turnstile', false); }
  assert.deepEqual((await startCode('secnoturn@example.test')).body, { result: 'sent' }, 'with Turnstile off nothing changes');
  await w.db.prepare('delete from email_codes').run();
});

// 4. The onboarding card -----------------------------------------------------------------------------------------------

test('POST /onboarding-signup refuses with the checked route’s words while Turnstile is on', async () => {
  const card = { email: 'secbot@example.test', first_name: 'Bot', last_name: 'One', role: 'Director', country: 'US', city: 'X' };
  await setModule('onboarding', true);
  await setModule('turnstile', true);
  try {
    const direct = await post(null, '/onboarding-signup', card, ip());
    const checked = await post(null, '/onboarding-signup/checked', card, ip());
    assert.deepEqual([direct.status, direct.body], [400, { error: 'Finish the quick “I’m human” check first.' }]);
    assert.deepEqual([direct.status, direct.body], [checked.status, checked.body]);
    assert.equal((await w.db.prepare("select count(*) as n from onboarding_signups where email = 'secbot@example.test'").first()).n, 0);
    assert.deepEqual((await post(null, '/onboarding-signup/checked', { ...card, token: 'good-onboard-123456' }, ip())).body, { result: 'ok' });
  } finally { await setModule('turnstile', false); }
  assert.deepEqual((await post(null, '/onboarding-signup', { ...card, email: 'secbot2@example.test' }, ip())).body, { result: 'ok' }, 'with Turnstile off the card goes straight in');
});

// 5. Hidden locations in search ----------------------------------------------------------------------------------------

test('member search matches a location only where that viewer would see it', async () => {
  const hid = await person({ handle: 'sechiddenloc', showLocation: 0, visible: 'everyone' });
  const shown = await person({ handle: 'secshownloc', visible: 'everyone' });
  await w.db.prepare("update profiles set location = 'Secretville, NJ' where id = ?1").bind(hid.id).run();
  await w.db.prepare("update profiles set location = 'Openville, NJ' where id = ?1").bind(shown.id).run();
  const asker = await person({ handle: 'secasker' });
  const find = async (who, query) => (await post(who, '/members/find', { query })).body.map((c) => c.handle);
  assert.deepEqual(await find(asker, 'secretville'), [], 'hidden from other members');
  assert.deepEqual(await find(asker, 'openville'), ['secshownloc']);
  assert.deepEqual(await find(hid, 'secretville'), ['sechiddenloc'], 'their own');
  assert.deepEqual(await find(mod, 'secretville'), ['sechiddenloc'], 'staff');
  assert.deepEqual(await find(null, 'openville'), [], 'visitors never see a location, so never match one');
});

// 6. Demo and AI accounts never sign in -------------------------------------------------------------------------------

test('demo and AI accounts: an emailed code, Google and Facebook all refuse them, and no sign-in is linked', async () => {
  const demo = await person({ handle: 'secdemo', email: 'demo-real@example.test', extra: { is_demo: 1 } });
  const ai = await person({ handle: 'secai', email: 'ai-real@example.test', extra: { is_ai: 1 } });
  await startCode(demo.email);
  const v = await post(null, '/auth/email/verify', { join: true, email: demo.email, code: codeFor(demo.email) }, ip());
  assert.deepEqual([v.status, v.body], [403, { error: 'account_paused' }]);
  const start = await get(null, '/auth/google/start?redirect_to=' + encodeURIComponent(APP + '/?join=1'), ip());
  const g = new URL(start.headers.get('location'));
  google.claims = { iss: 'https://accounts.google.com', aud: 'gcid', exp: Math.floor(Date.now() / 1000) + 600, nonce: g.searchParams.get('nonce'),
    sub: 'g-ai', email: ai.email, email_verified: true, name: 'AI' };
  const cb = await get(null, `/auth/google/callback?state=${g.searchParams.get('state')}&code=c`, cookieOf(start));
  assert.match(cb.headers.get('location'), /#ifc_error=account_paused$/);
  const fs = await get(null, '/auth/facebook/start?redirect_to=' + encodeURIComponent(APP + '/?join=1'), ip());
  fbMe = { id: 'fb-demo', name: 'Demo', email: demo.email };
  const fcb = await get(null, `/auth/facebook/callback?state=${new URL(fs.headers.get('location')).searchParams.get('state')}&code=x`, cookieOf(fs));
  assert.match(fcb.headers.get('location'), /#ifc_error=account_paused$/);
  const links = await w.db.prepare('select count(*) as n from auth_identities where profile_id in (?1, ?2)').bind(demo.id, ai.id).first();
  assert.equal(links.n, 0);
});

test('a demo person’s or AI guide’s session counts as signed out', async () => {
  const demo = await person({ handle: 'secdemo2', extra: { is_demo: 1 } });
  const ai = await person({ handle: 'secai2', extra: { is_ai: 1 } });
  for (const who of [demo, ai]) {
    assert.equal((await get(who, '/me')).status, 401);
    assert.deepEqual((await get(who, '/viewer')).body, { profile: null });
  }
  assert.equal((await get(admin, '/me')).status, 200);
});

test('a member invite for a demo person or AI guide can’t be redeemed into a session', async () => {
  for (const flag of ['is_demo', 'is_ai']) {
    const p = await person({ handle: 'secinv' + flag.replace('_', ''), extra: { [flag]: 1 } });
    const code = 'invite-code-' + flag + '-abcdefghijklmnop';
    await w.db.prepare('insert into member_invites (profile_id, invited_by, token_hash, expires_at) values (?1, ?2, ?3, ?4)')
      .bind(p.id, admin.id, await sha256Hex(code), new Date(Date.now() + 86400e3).toISOString()).run();
    const sessionsBefore = (await w.db.prepare('select count(*) as n from sessions where profile_id = ?1').bind(p.id).first()).n;
    const r = await post(null, '/member-invites/accept', { code });
    assert.deepEqual([r.status, r.body.errors], [410, ['This invite can’t be used any more. Ask for a new one.']]);
    assert.equal((await w.db.prepare('select count(*) as n from sessions where profile_id = ?1').bind(p.id).first()).n, sessionsBefore);
    assert.equal((await w.db.prepare('select accepted_at from member_invites where profile_id = ?1').bind(p.id).first()).accepted_at, null);
  }
});

// 7. Changing a member's sign-in email -------------------------------------------------------------------------------

test('changing a member’s sign-in email ends their sessions and unlinks Google and Facebook; demo people and other Super Admins are refused', async () => {
  const change = (id, email) => post(admin, `/admin/members/${id}/sign-in`, { kind: 'email', email });
  const ana = await person({ handle: 'secchange' });
  await w.db.batch([
    w.db.prepare("insert into auth_identities (provider, subject, profile_id, email) values ('google', 'g-change', ?1, ?2), ('facebook', 'fb-change', ?1, ?2), ('email', ?2, ?1, ?2)").bind(ana.id, ana.email),
    w.db.prepare("insert into auth_handoffs (code_hash, profile_id, expires_at) values ('h-change', ?1, ?2)").bind(ana.id, new Date(Date.now() + 60e3).toISOString()),
  ]);
  assert.equal((await get(ana, '/me')).status, 200);
  assert.deepEqual((await change(ana.id, 'secchange-new@example.test')).body, { ok: true });
  assert.equal((await get(ana, '/me')).status, 401, 'signed out everywhere');
  assert.equal((await w.db.prepare('select count(*) as n from auth_identities where profile_id = ?1').bind(ana.id).first()).n, 0);
  assert.equal((await w.db.prepare('select count(*) as n from auth_handoffs where profile_id = ?1').bind(ana.id).first()).n, 0);
  // A Google sign-in with the new address links again.
  const start = await get(null, '/auth/google/start?redirect_to=' + encodeURIComponent(APP + '/?join=1'), ip());
  const g = new URL(start.headers.get('location'));
  google.claims = { iss: 'https://accounts.google.com', aud: 'gcid', exp: Math.floor(Date.now() / 1000) + 600, nonce: g.searchParams.get('nonce'),
    sub: 'g-change', email: 'secchange-new@example.test', email_verified: true, name: 'Ana' };
  const cb = await get(null, `/auth/google/callback?state=${g.searchParams.get('state')}&code=c`, cookieOf(start));
  const handoff = new URLSearchParams(new URL(cb.headers.get('location')).hash.slice(1)).get('ifc_handoff');
  const ex = await post(null, '/auth/exchange', { code: handoff });
  assert.equal((await get({ token: ex.body.token }, '/me')).body.me.id, ana.id);

  const demo = await person({ handle: 'secchangedemo', extra: { is_demo: 1 } });
  assert.deepEqual((await change(demo.id, 'demo-new@example.test')).body.errors, ['Profile not found.']);
  const other = await person({ handle: 'secotheradmin', role: 'super_admin' });
  assert.deepEqual((await change(other.id, 'other-new@example.test')).body.errors, ['Another Super Admin changes their own sign-in in Settings.']);
  assert.equal((await get(other, '/me')).status, 200, 'nothing changed for them');
  assert.deepEqual((await change(admin.id, 'me-new@example.test')).body.errors, ['Change your own sign-in in Settings.']);
});

// 8. Malformed paths ---------------------------------------------------------------------------------------------------

test('a malformed %-escape in a path is a 400 with CORS headers, not a 500', async () => {
  const r = await get(null, '/profiles/%E0%A4%A', { Origin: APP });
  assert.deepEqual([r.status, r.body], [400, { error: 'bad_path' }]);
  assert.equal(r.headers.get('access-control-allow-origin'), APP);
  assert.equal((await get(null, '/no/such/%E0%A4%A')).status, 404, 'an unknown path is still not found');
});
