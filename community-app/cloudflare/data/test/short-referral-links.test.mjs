// Short referral links (migrations/0026_short_referral_links.sql; Joey, Nov 29, 2026: "EveryMember but can we simplify the
// refferal link? its too long..."). The switch short_referral_links starts off; codes are the handle, else 6 random characters.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name, handle, created = null }) {
  const id = crypto.randomUUID();
  const token = 'tok-sr' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')").bind(id, `sr${n}@example.test`, name, handle),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  if (created) await w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(id, created).run();
  return { id, token, name, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'short_referral_links'").bind(on ? 1 : 0).run();

let ana; let ben; let cy; let dee; let eve;
before(async () => {
  w = await startWorker();
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  if (!(await w.db.prepare('select 1 from billing_settings where id = 1').first())) {
    await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  }
  ana = await person({ name: 'Ana Reyes', handle: 'AnaReyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Long', handle: 'cy' });
  dee = await person({ name: 'Dee New', handle: 'deenew' });
  eve = await person({ name: 'Eve New', handle: 'evenew' });
  // Short referral links fold under Onboarding (nested switches): with Onboarding off they count as off whatever their own
  // switch says (nested-switches.test.mjs), so these tests run with Onboarding on.
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)").run();
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: a link is the long token, with no short code', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'short_referral_links'").first()).enabled, 0);
  const made = (await post(ana, '/billing/referral-link')).body;
  assert.match(made.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(made.shortCode, null);
  assert.equal((await get(ana, '/billing/referral-link')).body.shortCode, null);
});

test('switched on: a member who has a link keeps it (counts and long token) and gets their handle as the code', async () => {
  const before = (await get(ana, '/billing/referral-link')).body;
  const longToken = (await w.db.prepare('select id from referral_links where owner_id = ?1 and revoked_at is null').bind(ana.id).first()).id;
  await w.db.prepare('update referral_links set clicks = 4 where id = ?1').bind(longToken).run();
  await switchTo(true);
  const got = (await post(ana, '/billing/referral-link')).body;
  assert.equal(got.id, before.id, 'same link');
  assert.equal(got.shortCode, 'anareyes', 'the handle, lowercase');
  assert.equal(got.clicks, 4);
  assert.equal(got.token, undefined, 'no new token');
  assert.deepEqual((await post(ana, '/billing/referral-link')).body.shortCode, 'anareyes', 'asking again changes nothing');
  assert.equal((await get(ana, '/billing/referral-link')).body.shortCode, 'anareyes');
});

test('the short code works in any case; clicks count; a stranger link says no', async () => {
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'AnaReyes' })).body, { valid: true, referrer: 'Ana Reyes' });
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'anareyes' })).body, { valid: true, referrer: 'Ana Reyes' });
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'nobody-here' })).body, { valid: false });
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'a' })).body, { valid: false });
  assert.equal((await get(ana, '/billing/referral-link')).body.clicks, 6);
});

test('a new member claims through the short code, once; the counts and dashboard show it', async () => {
  assert.deepEqual((await post(ana, '/billing/referral-claim', { token: 'anareyes' })).body.errors, ['You can\'t refer yourself.']);
  assert.deepEqual((await post(dee, '/billing/referral-claim', { token: 'ANAREYES' })).body, { referrer: 'Ana Reyes' });
  assert.deepEqual((await post(dee, '/billing/referral-claim', { token: 'anareyes' })).body.errors, ['You\'ve already said who referred you.']);
  const link = (await get(ana, '/billing/referral-link')).body;
  assert.equal(link.signups, 1);
  const dash = (await get(ana, '/billing/ambassador-dashboard')).body;
  assert.equal(dash.link.shortCode, 'anareyes');
  assert.deepEqual(dash.referrals.map((r) => r.name), ['Dee New']);
});

test('the old long link keeps working beside the short one', async () => {
  // A fresh long-token link for Ben, made while the switch is off, then the code added.
  await switchTo(false);
  const made = (await post(ben, '/billing/referral-link')).body;
  await switchTo(true);
  assert.equal((await post(ben, '/billing/referral-link')).body.shortCode, 'benito');
  assert.deepEqual((await post(null, '/billing/referral-click', { token: made.token })).body, { valid: true, referrer: 'Ben Ito' });
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'benito' })).body, { valid: true, referrer: 'Ben Ito' });
  assert.deepEqual((await post(eve, '/billing/referral-claim', { token: made.token })).body, { referrer: 'Ben Ito' });
  assert.equal((await get(ben, '/billing/referral-link')).body.signups, 1);
});

test('a handle that is already some link\'s code, or too short, gets 6 random characters; the code never follows a handle change', async () => {
  // Cy's handle "cy" is too short to be a code.
  const c = (await post(cy, '/billing/referral-link')).body;
  assert.match(c.shortCode, /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/);
  assert.match(c.token, /^[A-Za-z0-9_-]{43}$/, 'a member with no link gets a new link');
  // Ana changes her handle; her code stays. Someone who later takes "anareyes" as a handle gets a random code.
  await w.db.prepare("update profiles set handle = 'ana-r' where id = ?1").bind(ana.id).run();
  assert.equal((await get(ana, '/billing/referral-link')).body.shortCode, 'anareyes');
  const fay = await person({ name: 'Fay Later', handle: 'anareyes2' });
  await w.db.prepare("update profiles set handle = 'ANAREYES' where id = ?1").bind(fay.id).run();
  const f = (await post(fay, '/billing/referral-link')).body;
  assert.notEqual(f.shortCode.toLowerCase(), 'anareyes');
  assert.match(f.shortCode, /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/);
});

test('turning a link off and getting a new one keeps the same short code; a turned-off code says no', async () => {
  assert.equal((await post(ana, '/billing/referral-link/revoke')).status, 200);
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'anareyes' })).body, { valid: false });
  const again = (await post(ana, '/billing/referral-link')).body;
  assert.equal(again.shortCode, 'anareyes');
  assert.equal(again.clicks, 0, 'a new link starts its own counts');
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'anareyes' })).body, { valid: true, referrer: 'Ana Reyes' });
  const rows = (await w.db.prepare('select short_code from referral_links where owner_id = ?1').bind(ana.id).all()).results.map((r) => r.short_code);
  assert.equal(rows.filter((r) => r !== null).length, 1, 'the code moved; only one row holds it');
});

test('switched off again: codes already given keep working, and nobody new gets one', async () => {
  await switchTo(false);
  assert.deepEqual((await post(null, '/billing/referral-click', { token: 'benito' })).body, { valid: true, referrer: 'Ben Ito' });
  const g = await person({ name: 'Gus Off', handle: 'gusoff' });
  const made = (await post(g, '/billing/referral-link')).body;
  assert.equal(made.shortCode, null);
  assert.equal((await get(ben, '/billing/referral-link')).body.shortCode, 'benito', 'shown while it exists');
});
