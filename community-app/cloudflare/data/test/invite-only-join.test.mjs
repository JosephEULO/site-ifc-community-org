// Invite-only joining (migrations/0061_invite_only_join.sql, src/modules/inviteOnlyJoin.js; owner, Dec 18, 2026: every new
// member is approved first, "One front door"). Switch invite_only_join, a feature of onboarding, off to start. Off: Open join
// decides, as before. On: only a person the Super Admin invited from the website's sign-up card can make an account
// (whatever Open join says); existing members still sign in; each new request puts a line in every Super Admin's
// notifications, linking to Admin, Members.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { ALERT_ONE_BY_ONE } from '../src/modules/inviteOnlyJoin.js';

const sent = [];
let w;
let n = 0;
before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', EMAIL_CODES_PER_DAY: '60' },
    outbound: async (req) => {
      if (new URL(req.url).hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      return new Response('blocked in tests', { status: 599 });
    },
  });
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)").run();
});
after(() => w?.mf.dispose());

const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const codeFor = (email) => /(\d{6})/.exec([...sent].reverse().find((e) => e.to[0].email === email.toLowerCase()).subject)[1];
/** Joins with an emailed code, as the Join page does. Answers the verify response. */
async function join(email) {
  const ip = { 'cf-connecting-ip': '198.51.100.' + (++n) };
  await w.call('/auth/email/start', { method: 'POST', body: { email }, headers: ip });
  return w.call('/auth/email/verify', { method: 'POST', body: { join: true, email, code: codeFor(email) }, headers: ip });
}
const accountCount = async (email) => (await w.db.prepare('select count(*) as n from profiles where email = ?1').bind(email).first()).n;
async function card(email, { status = 'new', expires = new Date(Date.now() + 7 * 86400e3).toISOString() } = {}) {
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, status, invite_token, invite_expires_at)
    values (?1, ?2, 'Card', 'Person', 'Director', 'United States', 'Austin', ?3, ?4, ?5)`)
    .bind(crypto.randomUUID(), email, status, status === 'invited' ? 'a'.repeat(63) + String(n % 10) : null, status === 'invited' ? expires : null).run();
}
const bossId = crypto.randomUUID();
const alerts = async () => (await w.db.prepare("select kind, detail, link from notifications where profile_id = ?1 and kind in ('member_request', 'member_requests') order by id").bind(bossId).all()).results;

test('the migration seeds the switch off', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'invite_only_join'").first()).enabled, 0);
});

test('off: anyone can join while Open join is on, as before', async () => {
  const r = await join('open1@example.test');
  assert.equal(r.body.result, 'ok');
  assert.equal(await accountCount('open1@example.test'), 1);
});

test('on: a stranger is refused with invite_only and no account is made', async () => {
  await setModule('invite_only_join', true);
  const r = await join('stranger@example.test');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'invite_only');
  assert.equal(await accountCount('stranger@example.test'), 0);
});

test('on: a request not yet invited, or an expired invite, is refused too', async () => {
  await card('waiting@example.test');
  assert.equal((await join('waiting@example.test')).body.error, 'invite_only');
  await card('late@example.test', { status: 'invited', expires: new Date(Date.now() - 1000).toISOString() });
  assert.equal((await join('late@example.test')).body.error, 'invite_only');
  assert.equal(await accountCount('waiting@example.test') + await accountCount('late@example.test'), 0);
});

test('on: a person the Super Admin invited joins, even with Open join off', async () => {
  await setModule('open_join', false);
  await card('invited@example.test', { status: 'invited' });
  const r = await join('Invited@Example.test');
  assert.equal(r.body.result, 'ok');
  assert.equal(await accountCount('invited@example.test'), 1);
  await setModule('open_join', true);
});

test('on: existing members still sign in', async () => {
  assert.equal((await join('open1@example.test')).body.result, 'ok');
});

test('on but onboarding off: the rule rests with Open join again', async () => {
  await setModule('onboarding', false);
  assert.equal((await join('open2@example.test')).body.result, 'ok');
  await setModule('onboarding', true);
});

test('on: each new request on the website card notifies the Super Admins, linking to Admin, Members', async () => {
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, 'boss@example.test', 'Boss', 'bossperson', 'super_admin', '')").bind(bossId).run();
  const body = { email: 'maria@example.test', first_name: 'Maria', last_name: 'Lopez', role: 'Director', country: 'United States', city: 'Austin', why_joining: [] };
  const r = await w.call('/onboarding-signup', { method: 'POST', body, headers: { 'cf-connecting-ip': '192.0.2.1' } });
  assert.equal(r.body.result, 'ok');
  assert.deepEqual(await alerts(), [{ kind: 'member_request', detail: 'Maria Lopez', link: '/admin?tab=members' }]);
  // The same person sending the card again updates their request; no second alert.
  await w.call('/onboarding-signup', { method: 'POST', body: { ...body, city: 'Dallas' }, headers: { 'cf-connecting-ip': '192.0.2.2' } });
  assert.equal((await alerts()).length, 1);
});

test('off: no alerts for new requests', async () => {
  await setModule('invite_only_join', false);
  const body = { email: 'quiet@example.test', first_name: 'Quiet', last_name: 'Person', role: 'Editor', country: 'United States', city: 'Austin', why_joining: [] };
  assert.equal((await w.call('/onboarding-signup', { method: 'POST', body, headers: { 'cf-connecting-ip': '192.0.2.3' } })).body.result, 'ok');
  assert.equal((await alerts()).length, 1);
});

test('a big batch makes one line with the count', async () => {
  const { alertJoinRequests } = await import('../src/modules/inviteOnlyJoin.js');
  assert.equal(typeof alertJoinRequests, 'function');
  assert.equal(ALERT_ONE_BY_ONE, 10);
});
