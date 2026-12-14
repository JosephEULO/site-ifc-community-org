// Invite links that open the main site's sign-up (src/modules/inviteFrontSignup.js, migrations/0047). The switch
// invite_to_front_signup starts off; the main site asks POST /front-site/invite for the inviter's name (and photo, when
// public) and passes the code along with the card, and the member who shared it gets the referral once the card joins.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { cleanReferralCode, creditCardReferral, REFERRAL_CODE } from '../src/modules/inviteFrontSignup.js';
import { syncFrontSiteSignups, mapFrontCard } from '../src/modules/frontSiteSync.js';
import { ringForRole, ringColorOf, NO_ROLE_RING } from '../src/roleRing.js';
import { visitorPhotoOf } from '../src/profiles.js';

const MAIN = 'https://www.theindiefilmcollective.org';
let w; let front;
let n = 0;

async function person({ name, handle, email, created = null, extra = {} }) {
  const id = crypto.randomUUID();
  const token = 'tok-if' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')")
      .bind(id, email ?? `if${n}@example.test`, name, handle),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
  ]);
  if (created) await w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(id, created).run();
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, name };
}
const post = (who, path, body = {}, headers = {}) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const lookup = (code, { origin = MAIN, ip = '203.0.113.7' } = {}) =>
  w.call('/front-site/invite', { method: 'POST', body: { code }, headers: { Origin: origin, 'cf-connecting-ip': ip } });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const clicks = async (owner) => (await first('select clicks from referral_links where owner_id = ?1 and revoked_at is null', owner.id)).clicks;
const tok = (c) => c.repeat(64);

/** A card the way the main site's sign-up leaves it here, invited, with the code it came with. */
async function invitedCard({ email, code, token }) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, status,
      invite_token, invite_expires_at, referral_code) values (?1, ?2, 'Nia', 'Reyes', 'Director', 'US', null, 'Newark', '[]', 'invited', ?3, ?4, ?5)`)
    .bind(id, email, token, new Date(Date.now() + 86400e3).toISOString(), code).run();
  return id;
}

let ana; let bo; let longToken;

before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', FRONT_SITE_ORIGIN: `${MAIN},https://theindiefilmcollective.org` },
    d1: { FRONT_DB: 'front-db-' + Math.random() },
  });
  front = await w.mf.getD1Database('FRONT_DB');
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  if (!(await first('select 1 as x from billing_settings where id = ?1', 1))) {
    await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  }
  await setModule('onboarding', true);
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes',
    extra: { avatar: JSON.stringify({ url: 'https://media.example.test/avatar/800/ana.webp' }) } });
  bo = await person({ name: 'Bo Lin', handle: 'bolin' });
  longToken = (await post(ana, '/billing/referral-link')).body.token;
  assert.match(longToken, /^[A-Za-z0-9_-]{43}$/);
});
after(async () => { await w?.mf.dispose(); });

test('the code shape: 3 to 64 letters, digits, _ and -; anything else is dropped', () => {
  assert.equal(cleanReferralCode(' anareyes '), 'anareyes');
  assert.equal(cleanReferralCode('a'.repeat(43)), 'a'.repeat(43));
  for (const bad of ['ab', 'a'.repeat(65), 'ana reyes', '<script>', 'ana/../x', null, 42, undefined]) assert.equal(cleanReferralCode(bad), null);
  assert.ok(REFERRAL_CODE.test('Ab_-9'));
});

test('flag off (the default): the switch row is off, and the main site is told so (it keeps sending people to /r/<code>)', async () => {
  assert.equal((await first("select enabled from community_modules where id = 'invite_to_front_signup'")).enabled, 0);
  const before = await clicks(ana);
  const r = await lookup(longToken);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { on: false });
  assert.equal(await clicks(ana), before, 'no click counted here: the community page counts it');
  // A card claimed while the switch is off earns no referral from its code.
  const cy = await person({ name: 'Cy Off', handle: 'cyoff', email: 'cy.off@example.test' });
  await invitedCard({ email: 'cy.off@example.test', code: longToken, token: tok('a') });
  assert.equal((await post(cy, '/onboarding/claim', { invite: tok('a') })).body, true);
  assert.equal(await first('select * from referrals where referred_id = ?1', cy.id), null);
});

test('only the main site may ask: another origin, or none, is refused', async () => {
  await setModule('invite_to_front_signup', true);
  const evil = await lookup(longToken, { origin: 'https://evil.example.test' });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null, 'a stranger site can\'t even read the refusal');
  // The community app's own site is not the main site either (it has its own /r/ page).
  assert.equal((await lookup(longToken, { origin: 'https://ifc-staging.pages.dev' })).status, 403);
  const none = await w.call('/front-site/invite', { method: 'POST', body: { code: longToken } });
  assert.equal(none.status, 403);
});

test('valid code: the inviter\'s name, and their picture as a visitor sees it with its role outline; the click counted', async () => {
  const before = await clicks(ana);
  // The picture is on the card every visitor reads, whoever the profile is open to (not only "Everyone").
  const r = await lookup(longToken);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { on: true, valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://media.example.test/avatar/400/ana.webp', referrerRing: '#8A8A8A' },
    'no primary role: gray');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), MAIN);
  assert.equal(await clicks(ana), before + 1);
  assert.ok(!JSON.stringify(r.body).includes('@'), 'no email');
  // Her primary role is a producer: the producers' green, from the role's department; her second role doesn't count.
  await w.db.batch([
    w.db.prepare("insert or ignore into departments (id, label, sort_order) values ('producing', 'Producing', 2), ('camera', 'Camera', 3)"),
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1), ('actor', 'Actors', 2)"),
    w.db.prepare(`insert or ignore into roles (id, label, category_id, department_id) values ('producer', 'Producer', 'crew', 'producing'),
      ('gaffer', 'Gaffer', 'crew', 'camera'), ('lead-actor', 'Lead actor', 'actor', null), ('photographer', 'Photographer', 'crew', 'producing')`),
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'producer', 1), (?1, 'gaffer', 2)").bind(ana.id),
  ]);
  const open = await lookup(longToken, { origin: 'https://theindiefilmcollective.org' });
  assert.deepEqual(open.body, { on: true, valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://media.example.test/avatar/400/ana.webp', referrerRing: '#16A34A' });
  assert.equal(open.headers.get('Access-Control-Allow-Origin'), 'https://theindiefilmcollective.org');
  // No picture: text only. A picture kept as a path comes as its path (the main site makes the address).
  const boToken = (await post(bo, '/billing/referral-link')).body.token;
  assert.deepEqual((await lookup(boToken)).body, { on: true, valid: true, referrer: 'Bo Lin' });
  await w.db.prepare('update profiles set avatar = ?2 where id = ?1').bind(bo.id, JSON.stringify({ path: `profile/${bo.id}/avatar/800/bo.webp` })).run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'lead-actor', 1)").bind(bo.id).run();
  assert.deepEqual((await lookup(boToken)).body, { on: true, valid: true, referrer: 'Bo Lin', referrerPhoto: `profile/${bo.id}/avatar/400/bo.webp`, referrerRing: '#FFE14D' },
    'an actor: the category rule');
  // An unsafe picture is no picture.
  await w.db.prepare('update profiles set avatar = ?2 where id = ?1').bind(bo.id, JSON.stringify({ url: 'javascript:alert(1)' })).run();
  assert.deepEqual((await lookup(boToken)).body, { on: true, valid: true, referrer: 'Bo Lin' });
  await w.db.prepare('update profiles set avatar = null where id = ?1').bind(bo.id).run();
  // A trashed member's link is no invitation at all.
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(ana.id, new Date().toISOString()).run();
  assert.deepEqual((await lookup(longToken)).body, { on: true, valid: false });
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(ana.id).run();
});

test('the outline colour follows the app\'s rules: the role\'s own rule, then department, then category; gray otherwise', async () => {
  assert.equal(ringForRole({ id: 'photographer', department_id: 'producing', category_id: 'crew' }), '#D92D27', 'a role rule beats its department');
  assert.equal(ringForRole({ id: 'producer', department_id: 'producing', category_id: 'crew' }), '#16A34A');
  assert.equal(ringForRole({ id: 'lead-actor', department_id: null, category_id: 'actor' }), '#FFE14D');
  assert.equal(ringForRole({ id: 'caterer', department_id: null, category_id: 'crew' }), NO_ROLE_RING);
  assert.equal(ringForRole(null), '#8A8A8A');
  assert.equal(await ringColorOf({ DB: w.db }, null), '#8A8A8A', 'no primary role (or an AI account): gray');
  assert.equal(await ringColorOf({ DB: w.db }, 'producer'), '#16A34A');
  assert.equal(await ringColorOf({ DB: w.db }, 'gone-role'), '#8A8A8A');
  // An AI account's picture comes with the no-role gray.
  const bot = await person({ name: 'Helper AI', handle: 'helperai', extra: { is_ai: 1, avatar: JSON.stringify({ url: 'https://media.example.test/avatar/800/ai.webp' }) } });
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'producer', 1)").bind(bot.id).run();
  assert.deepEqual(await visitorPhotoOf({ DB: w.db }, bot.id), { photo: 'https://media.example.test/avatar/400/ai.webp', isAi: true, roleId: null });
});

test('invalid code: plain valid false, nothing counted, no error page', async () => {
  const before = await clicks(ana);
  for (const code of ['nobody-here', 'x'.repeat(43), 'ab', '<b>hi</b>', '']) {
    const r = await lookup(code);
    assert.equal(r.status, 200, code);
    assert.deepEqual(r.body, { on: true, valid: false });
  }
  // A revoked link, or a deleted inviter, is no longer an invitation.
  const gone = await person({ name: 'Gone Member', handle: 'gonemember' });
  const goneToken = (await post(gone, '/billing/referral-link')).body.token;
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, new Date().toISOString()).run();
  assert.deepEqual((await lookup(goneToken)).body, { on: true, valid: false });
  assert.equal(await clicks(ana), before);
});

test('signup credited: the code rides on the card; when its person joins, the inviter gets the referral, once', async () => {
  // The community's own intake keeps the code (and the first code wins on a re-submission).
  const r = await w.call('/onboarding-signup', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.20' },
    body: { email: 'dee.new@example.test', first_name: 'Dee', last_name: 'New', role: 'Director', country: 'US', city: 'Newark', referral_code: longToken } });
  assert.deepEqual(r.body, { result: 'ok' });
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'dee.new@example.test')).referral_code, longToken);
  await w.call('/onboarding-signup', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.20' },
    body: { email: 'dee.new@example.test', first_name: 'Dee', last_name: 'New', role: 'Director', country: 'US', city: 'Newark', referral_code: 'someone-else' } });
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'dee.new@example.test')).referral_code, longToken);
  // A code without a code's shape is dropped, and the card is still taken.
  const bad = await w.call('/onboarding-signup', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.21' },
    body: { email: 'odd@example.test', first_name: 'Odd', last_name: 'One', role: 'Director', country: 'US', city: 'Newark', referral_code: 'no spaces!' } });
  assert.deepEqual(bad.body, { result: 'ok' });
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'odd@example.test')).referral_code, null);

  // The invite goes out (senders.js); the person joins with that link and claims the card.
  await w.db.prepare("update onboarding_signups set status = 'invited', invite_token = ?2, invite_expires_at = ?3 where email = ?1")
    .bind('dee.new@example.test', tok('b'), new Date(Date.now() + 86400e3).toISOString()).run();
  const dee = await person({ name: 'Dee New', handle: 'deenew', email: 'dee.new@example.test' });
  const signupsBefore = (await first('select signups from referral_links where owner_id = ?1 and revoked_at is null', ana.id)).signups;
  assert.equal((await post(dee, '/onboarding/claim', { invite: tok('b') })).body, true);
  const ref = await first('select referrer_id, link_id from referrals where referred_id = ?1', dee.id);
  assert.equal(ref.referrer_id, ana.id);
  assert.equal((await first('select signups from referral_links where id = ?1', ref.link_id)).signups, signupsBefore + 1);
  // Join's own claim now says they already have a referrer.
  assert.deepEqual((await post(dee, '/billing/referral-claim', { token: longToken })).body.errors, ['You\'ve already said who referred you.']);
});

test('signup credited by Join\'s rules: not your own link, not an AI account, not someone referred already', async () => {
  // Ana's own link on her own card: no referral.
  const anaCard = await person({ name: 'Ana Two', handle: 'anatwo', email: 'ana.two@example.test' });
  const anaTwoToken = (await post(anaCard, '/billing/referral-link')).body.token;
  await invitedCard({ email: 'ana.two@example.test', code: anaTwoToken, token: tok('c') });
  assert.equal((await post(anaCard, '/onboarding/claim', { invite: tok('c') })).body, true);
  assert.equal(await first('select 1 as x from referrals where referred_id = ?1', anaCard.id), null);
  // An AI account (it can't sign in to claim a card, but the rule holds on its own too): no referral.
  const bot = await person({ name: 'Helper Bot', handle: 'helperbot', email: 'bot@example.test', extra: { is_ai: 1 } });
  assert.equal(await creditCardReferral({ DB: w.db }, longToken, bot.id), false);
  assert.equal(await first('select 1 as x from referrals where referred_id = ?1', bot.id), null);
  // Someone who already said Bo referred them keeps Bo.
  const boToken = (await post(bo, '/billing/referral-link')).body.token;
  const eve = await person({ name: 'Eve Kim', handle: 'evekim', email: 'eve@example.test' });
  assert.deepEqual((await post(eve, '/billing/referral-claim', { token: boToken })).body, { referrer: 'Bo Lin' });
  await invitedCard({ email: 'eve@example.test', code: longToken, token: tok('e') });
  assert.equal((await post(eve, '/onboarding/claim', { invite: tok('e') })).body, true);
  assert.equal((await first('select referrer_id from referrals where referred_id = ?1', eve.id)).referrer_id, bo.id);
  // An old account (outside the referral window): no referral.
  const old = await person({ name: 'Old Timer', handle: 'oldtimer', email: 'old@example.test', created: '2020-01-01T00:00:00.000Z' });
  await invitedCard({ email: 'old@example.test', code: longToken, token: tok('f') });
  assert.equal((await post(old, '/onboarding/claim', { invite: tok('f') })).body, true);
  assert.equal(await first('select 1 as x from referrals where referred_id = ?1', old.id), null);
});

test('the front-site job carries the code from the main site\'s card, and works before that column exists there', async () => {
  // Before the front Worker's migration 0003: no referral_code column; cards still copy.
  await front.prepare(`create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
    last_name text not null, role text not null, role_other text not null default '', country text not null, state text not null default '',
    city text not null, work_link text not null default '', why_joining text not null default '[]', created_at text not null default '',
    country_name text not null default '', place_label text not null default '', consent text not null default '', unsubscribed_at text)`).run();
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, consent)
    values ('early@example.test', 'Ea', 'Rly', 'director', 'US', 'Newark', 'launch-v1')`).run();
  assert.equal((await syncFrontSiteSignups({ DB: w.db, FRONT_DB: front })).body.copied, 1);
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'early@example.test')).referral_code, null);
  // After it: the code comes across when it has a code's shape.
  await front.prepare("alter table onboarding_signups add column referral_code text not null default ''").run();
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, consent, referral_code)
    values ('fay@example.test', 'Fay', 'Ro', 'director', 'US', 'Newark', 'launch-v1', ?1), ('gus@example.test', 'Gus', 'Ro', 'director', 'US', 'Newark', 'launch-v1', 'not a code')`)
    .bind(longToken).run();
  assert.equal((await syncFrontSiteSignups({ DB: w.db, FRONT_DB: front })).body.copied, 2);
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'fay@example.test')).referral_code, longToken);
  assert.equal((await first('select referral_code from onboarding_signups where email = ?1', 'gus@example.test')).referral_code, null);
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: 'A', last_name: 'B', role: 'x', city: 'C', referral_code: '' }).referral_code, undefined);
});

test('the lookup is limited per connection', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await lookup('nobody-here', { ip: '192.0.2.99' });
  assert.equal(last.status, 429);
  assert.deepEqual(last.body, { error: 'slow_down' });
  assert.equal(last.headers.get('Access-Control-Allow-Origin'), MAIN, 'the main site can read the refusal');
  assert.equal((await lookup('nobody-here', { ip: '192.0.2.100' })).status, 200, 'another connection still gets through');
});

test('switched back off: the main site is told so again; Onboarding off turns it off too', async () => {
  await setModule('invite_to_front_signup', false);
  assert.deepEqual((await lookup(longToken, { ip: '192.0.2.1' })).body, { on: false });
  await setModule('invite_to_front_signup', true);
  // Onboarding off closes the route itself (nested switches: 404 module_off); the main site falls back to /r/<code> on any
  // answer but a 200 or 429.
  await setModule('onboarding', false);
  const closed = await lookup(longToken, { ip: '192.0.2.1' });
  assert.equal(closed.status, 404);
  assert.equal(closed.body.error, 'module_off');
  await setModule('onboarding', true);
});
