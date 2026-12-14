// Invite requests count for the inviter (src/modules/inviteRequestCredit.js, migrations/0048). A sign-up card that
// reaches the community with a live invite code counts once for the member who shared it ("Invited"), whatever the switch
// says; the switch invite_request_credit (starts off) only decides whether the counts are shown. "Became members" stays
// the referrals count.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker, splitSql, root } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { recordInviteRequest, recordPendingInviteRequests, invitedCountFor } from '../src/modules/inviteRequestCredit.js';
import { syncFrontSiteSignups } from '../src/modules/frontSiteSync.js';

let w; let front;
let n = 0;
let ana; let bo; let admin; let anaToken; let boToken;

async function person({ name, handle, email, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'tok-irc' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, email ?? `irc${n}@example.test`, name, handle, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
  ]);
  return { id, token, name };
}
const post = (who, path, body = {}, headers = {}) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const rows = async () => (await first('select count(*) as n from invite_requests')).n;
let ipN = 0;
const card = (email, referral_code) => post(null, '/onboarding-signup', {
  email, first_name: 'Nia', last_name: 'Reyes', role: 'Director', country: 'US', city: 'Newark', why_joining: [], ...(referral_code !== undefined ? { referral_code } : {}),
}, { 'cf-connecting-ip': `198.51.100.${++ipN}` });
/** A card written straight to the table (as an older card already here, before this switch). */
async function oldCard(email, code) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, referral_code)
    values (?1, ?2, 'Ola', 'Kim', 'Editor', 'US', 'Newark', '[]', ?3)`).bind(id, email, code).run();
  return id;
}

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, d1: { FRONT_DB: 'front-db-' + Math.random() } });
  front = await w.mf.getD1Database('FRONT_DB');
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  if (!(await first('select 1 as x from billing_settings where id = ?1', 1))) {
    await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  }
  await setModule('onboarding', true);
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes', email: 'ana.reyes@example.test' });
  bo = await person({ name: 'Bo Lin', handle: 'bolin' });
  admin = await person({ name: 'Sam Admin', handle: 'samadmin', role: 'super_admin' });
  anaToken = (await post(ana, '/billing/referral-link')).body.token;
  boToken = (await post(bo, '/billing/referral-link')).body.token;
  assert.match(anaToken, /^[A-Za-z0-9_-]{43}$/);
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off, and a card through a live link is recorded anyway (no data lost while it is off)', async () => {
  assert.equal((await first("select enabled from community_modules where id = 'invite_request_credit'")).enabled, 0);
  assert.equal((await card('one@example.test', anaToken)).body.result, 'ok');
  assert.equal(await invitedCountFor({ DB: w.db }, ana.id), 1);
  // While off, the member's dashboard has no "Invited" count and the Super Admin's list says it's off.
  const dash = await get(ana, '/billing/ambassador-dashboard');
  assert.equal(dash.status, 200);
  assert.equal('invited' in dash.body, false);
  assert.deepEqual((await get(admin, '/billing/invite-counts')).body, { on: false });
});

test('idempotent: the same card sent again, re-checked, or read again by the job never counts twice', async () => {
  const env = { DB: w.db };
  const before = await invitedCountFor(env, ana.id);
  assert.equal((await card('two@example.test', anaToken)).body.result, 'ok');
  assert.equal((await card('two@example.test', anaToken)).body.result, 'ok');
  assert.equal((await card('two@example.test', boToken)).body.result, 'ok', 'a card keeps the first code it came with');
  const id = (await first("select id from onboarding_signups where email = 'two@example.test'")).id;
  assert.equal(await recordInviteRequest(env, id), false, 'already recorded');
  await recordPendingInviteRequests(env);
  await recordPendingInviteRequests(env);
  assert.equal(await invitedCountFor(env, ana.id), before + 1);
  assert.equal(await invitedCountFor(env, bo.id), 0);
  assert.equal((await first('select count(*) as n from invite_requests where signup_id = ?1', id)).n, 1);
});

test('a revoked link, a bad code, an unknown code, or the inviter\'s own email credit no one (and are not checked again)', async () => {
  const env = { DB: w.db };
  const cy = await person({ name: 'Cy Old', handle: 'cyold' });
  const cyToken = (await post(cy, '/billing/referral-link')).body.token;
  assert.equal((await post(cy, '/billing/referral-link/revoke')).status, 200);
  assert.equal((await card('three@example.test', cyToken)).body.result, 'ok');
  assert.equal(await invitedCountFor(env, cy.id), 0, 'revoked link');
  // A code without a code's shape is dropped at the door; a well-shaped unknown one is checked and credits no one.
  assert.equal((await card('four@example.test', '<script>')).body.result, 'ok');
  assert.equal((await first("select referral_code from onboarding_signups where email = 'four@example.test'")).referral_code, null);
  assert.equal((await card('five@example.test', 'nosuchcode123')).body.result, 'ok');
  const five = await first("select r.referrer_id from invite_requests r join onboarding_signups s on s.id = r.signup_id where s.email = 'five@example.test'");
  assert.deepEqual({ ...five }, { referrer_id: null }, 'kept with no referrer, so the job does not check it again');
  // Self-referral: a card with the inviter's own email.
  const before = await invitedCountFor(env, ana.id);
  assert.equal((await card('ana.reyes@example.test', anaToken)).body.result, 'ok');
  assert.equal(await invitedCountFor(env, ana.id), before);
  // A card without a code is never a request.
  const total = await rows();
  assert.equal((await card('six@example.test')).body.result, 'ok');
  assert.equal(await rows(), total);
  // Nothing is left for the job.
  assert.deepEqual(await recordPendingInviteRequests(env), { checked: 0, credited: 0 });
});

test('the front-site job: copied cards count for their inviter once, however often the job runs', async () => {
  const env = { DB: w.db };
  await front.prepare(`create table if not exists onboarding_signups (id integer primary key autoincrement, email text, first_name text, last_name text,
    role text, role_other text, country text, country_name text, state text, city text, place_label text, work_link text, why_joining text,
    created_at text, consent text, unsubscribed_at text, referral_code text)`).run();
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, why_joining, created_at, consent, referral_code)
    values ('front1@example.test', 'Lu', 'Park', 'Director', 'US', 'Newark', '[]', ?1, 'yes', ?2)`).bind(new Date().toISOString(), boToken).run();
  const before = await invitedCountFor(env, bo.id);
  const run = await post(admin, '/senders/run', { cron: '*/10 * * * *' });
  assert.equal(run.status, 200);
  assert.equal(await invitedCountFor(env, bo.id), before + 1);
  await post(admin, '/senders/run', { cron: '*/10 * * * *' });
  await syncFrontSiteSignups(env);
  await recordPendingInviteRequests(env);
  assert.equal(await invitedCountFor(env, bo.id), before + 1);
});

test('the backfill: cards already here with a short code are counted by the migration, long tokens by the job', async () => {
  const env = { DB: w.db };
  // A short code for Bo.
  await w.db.prepare("update referral_links set short_code = 'bolin' where owner_id = ?1 and revoked_at is null").bind(bo.id).run();
  // Older cards, as they were before this migration: no invite_requests rows.
  const s1 = await oldCard('old1@example.test', 'BoLin');
  const s2 = await oldCard('old2@example.test', anaToken);
  const s3 = await oldCard('old3@example.test', 'unknown-code');
  await oldCard('ana.reyes+x@example.test', 'nobody');
  const bBefore = await invitedCountFor(env, bo.id);
  const aBefore = await invitedCountFor(env, ana.id);
  const sql = readFileSync(root + 'migrations/0048_invite_request_credit.sql', 'utf8');
  for (const s of splitSql(sql)) await w.db.prepare(s).run();
  for (const s of splitSql(sql)) await w.db.prepare(s).run(); // running it again changes nothing
  assert.equal(await invitedCountFor(env, bo.id), bBefore + 1, 'short code, any case');
  assert.equal((await first('select referrer_id from invite_requests where signup_id = ?1', s1)).referrer_id, bo.id);
  assert.equal(await first('select 1 as x from invite_requests where signup_id = ?1', s2), null, 'a long token needs its hash: left for the job');
  const job = await recordPendingInviteRequests(env);
  assert.equal(job.credited, 1);
  assert.equal(await invitedCountFor(env, ana.id), aBefore + 1);
  assert.equal((await first('select referrer_id from invite_requests where signup_id = ?1', s3)).referrer_id, null);
  // A card deleted from Admin takes its count with it.
  await w.db.prepare('delete from onboarding_signups where id = ?1').bind(s1).run();
  assert.equal(await invitedCountFor(env, bo.id), bBefore);
});

test('switch on: the member sees Invited beside Became members; the Super Admin sees counts per inviter, no emails', async () => {
  await setModule('invite_request_credit', true);
  const env = { DB: w.db };
  const dash = (await get(ana, '/billing/ambassador-dashboard')).body;
  assert.equal(dash.invited, await invitedCountFor(env, ana.id));
  assert.ok(dash.invited >= 2);
  assert.equal(Array.isArray(dash.referrals), true);
  const counts = await get(admin, '/billing/invite-counts');
  assert.equal(counts.status, 200);
  assert.equal(counts.body.on, true);
  const a = counts.body.members.find((m) => m.memberId === ana.id);
  assert.deepEqual(Object.keys(a).sort(), ['becameMembers', 'handle', 'invited', 'memberId', 'name']);
  assert.equal(a.invited, dash.invited);
  assert.ok(!JSON.stringify(counts.body).includes('@example.test'), 'no emails');
  // Members can't read everyone's counts.
  assert.equal((await get(ana, '/billing/invite-counts')).status >= 400, true);
  // Onboarding off closes the switch it folds under.
  await setModule('onboarding', false);
  assert.equal('invited' in (await get(ana, '/billing/ambassador-dashboard')).body, false);
  await setModule('onboarding', true);
});
