// The Founding Member badge (migrations/0052_founding_member_badge.sql). A member whose account was created before
// 2027-01-01T05:00:00Z is a Founding Member, worked out from profiles.created_at. The Super Admin can grant or revoke it by
// hand (POST /admin/founding-member), and every change is audited. The switch founding_member_badge starts off, and off
// no profile or member card carries founding_member.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { FOUNDING_CUTOFF, isFoundingMember } from '../src/modules/foundingMember.js';

let w;
let n = 0;
async function person({ name, handle, createdAt, role = 'member', ai = 0 }) {
  const id = crypto.randomUUID();
  const token = 'tok-fm' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6, ?7)")
      .bind(id, `fm${n}@example.test`, name, handle, role, createdAt, ai),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name, handle };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'founding_member_badge'").bind(on ? 1 : 0).run();
const setStatus = (as, member, status) => post(as, '/admin/founding-member', { member: member.id, status });
const card = async (viewer, who) => (await post(viewer, '/members/find', { query: who.handle })).body.find((c) => c.id === who.id);
const flags = async (viewer, who) => ({
  profile: (await get(viewer, `/profiles/${who.id}`)).body.founding_member === true,
  page: (await get(viewer, `/profile-page/${who.handle}`)).body.profile?.founding_member === true,
  card: (await card(viewer, who))?.founding_member === true,
});

let boss; let mod; let early; let lastMs; let firstAfter; let late; let bot;
before(async () => {
  w = await startWorker();
  boss = await person({ name: 'Sam Boss', handle: 'fmboss', createdAt: '2025-03-01T12:00:00.000Z', role: 'super_admin' });
  mod = await person({ name: 'Mo Dee', handle: 'fmmod', createdAt: '2025-03-01T12:00:00.000Z', role: 'moderator' });
  early = await person({ name: 'Ada Early', handle: 'fmearly', createdAt: '2026-06-15T09:30:00.000Z' });
  // The boundary: the last millisecond before midnight on Jan 1, 2027 in UTC-5, and that midnight itself.
  lastMs = await person({ name: 'Lee Last', handle: 'fmlast', createdAt: '2027-01-01T04:59:59.999Z' });
  firstAfter = await person({ name: 'Fay First', handle: 'fmfirst', createdAt: '2027-01-01T05:00:00.000Z' });
  late = await person({ name: 'Lou Late', handle: 'fmlate', createdAt: '2027-03-10T15:00:00.000Z' });
  bot = await person({ name: 'Helper Bot', handle: 'fmbot', createdAt: '2025-01-01T00:00:00.000Z', ai: 1 });
});
after(async () => { await w?.mf.dispose(); });

test('the cutoff is midnight on Jan 1, 2027 at UTC-5, compared as an instant', () => {
  assert.equal(FOUNDING_CUTOFF, '2027-01-01T05:00:00.000Z');
  assert.equal(isFoundingMember('2027-01-01T04:59:59.999Z'), true);
  assert.equal(isFoundingMember('2027-01-01T05:00:00.000Z'), false);
  // Late on Dec 31 at UTC-5 is still before; the first instant of Jan 1 at UTC-5 is not. Offsets are honoured.
  assert.equal(isFoundingMember('2026-12-31T23:59:59.999-05:00'), true);
  assert.equal(isFoundingMember('2027-01-01T00:00:00.000-05:00'), false);
  // Midnight UTC on Jan 1, 2027 is still Dec 31 at UTC-5, so it counts.
  assert.equal(isFoundingMember('2027-01-01T00:00:00.000Z'), true);
  assert.equal(isFoundingMember(null), false);
  assert.equal(isFoundingMember('not a date'), false);
  assert.equal(isFoundingMember('2027-06-01T00:00:00.000Z', 'granted'), true);
  assert.equal(isFoundingMember('2025-06-01T00:00:00.000Z', 'revoked'), false);
});

test('the switch starts off, and off nobody carries the badge anywhere', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'founding_member_badge'").first()).enabled, 0);
  for (const who of [early, lastMs]) {
    assert.deepEqual(await flags(boss, who), { profile: false, page: false, card: false });
    assert.deepEqual(await flags(early, who), { profile: false, page: false, card: false });
  }
});

test('a missing switch row also reads as off', async () => {
  await w.db.prepare("delete from community_modules where id = 'founding_member_badge'").run();
  assert.deepEqual(await flags(boss, early), { profile: false, page: false, card: false });
  await w.db.prepare("insert into community_modules (id, enabled) values ('founding_member_badge', 0)").run();
});

test('on: members who joined before the cutoff carry it on the profile, the profile page and member cards', async () => {
  await switchTo(true);
  for (const who of [early, lastMs]) {
    assert.deepEqual(await flags(boss, who), { profile: true, page: true, card: true }, who.name);
    assert.deepEqual(await flags(late, who), { profile: true, page: true, card: true }, who.name);
  }
});

test('on: members who joined at or after the cutoff do not', async () => {
  for (const who of [firstAfter, late]) assert.deepEqual(await flags(boss, who), { profile: false, page: false, card: false }, who.name);
});

test('on: AI accounts never carry it', async () => {
  assert.equal((await get(boss, `/profiles/${bot.id}`)).body.founding_member, undefined);
});

test('only the Super Admin can grant or revoke it', async () => {
  for (const as of [null, early, mod]) {
    const r = await setStatus(as, late, 'granted');
    assert.ok([401, 403].includes(r.status), `${as?.name ?? 'signed out'}: ${r.status}`);
  }
  assert.equal((await w.db.prepare('select count(*) as c from founding_member_overrides').first()).c, 0);
  assert.equal((await w.db.prepare("select count(*) as c from audit_log where action like 'founding_member_%'").first()).c, 0);
});

test('a manual grant shows the badge for a member who joined after the cutoff, and is audited', async () => {
  const r = await setStatus(boss, late, 'granted');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { status: 'granted', founding: true });
  assert.deepEqual(await flags(early, late), { profile: true, page: true, card: true });
  const a = await w.db.prepare("select * from audit_log where action = 'founding_member_grant' and target_id = ?1").bind(late.id).first();
  assert.ok(a, 'audited');
  assert.equal(a.actor_id, boss.id);
  assert.equal(a.target_kind, 'member');
  assert.deepEqual(JSON.parse(a.before), { status: 'auto' });
  assert.deepEqual(JSON.parse(a.after), { status: 'granted' });
  assert.match(a.summary, /Lou Late/);
});

test('a manual revoke hides the badge for a member who joined before the cutoff, and is audited', async () => {
  const r = await setStatus(boss, early, 'revoked');
  assert.deepEqual(r.body, { status: 'revoked', founding: false });
  assert.deepEqual(await flags(late, early), { profile: false, page: false, card: false });
  const a = await w.db.prepare("select * from audit_log where action = 'founding_member_revoke' and target_id = ?1").bind(early.id).first();
  assert.ok(a, 'audited');
  assert.equal(a.actor_id, boss.id);
  assert.deepEqual(JSON.parse(a.before), { status: 'auto' });
  assert.deepEqual(JSON.parse(a.after), { status: 'revoked' });
});

test('revoking a grant and resetting to the join date are audited too', async () => {
  await setStatus(boss, late, 'revoked');
  const a = await w.db.prepare("select * from audit_log where action = 'founding_member_revoke' and target_id = ?1").bind(late.id).first();
  assert.deepEqual(JSON.parse(a.before), { status: 'granted' });
  const r = await setStatus(boss, early, 'auto');
  assert.deepEqual(r.body, { status: 'auto', founding: true });
  assert.equal((await w.db.prepare('select count(*) as c from founding_member_overrides where profile_id = ?1').bind(early.id).first()).c, 0);
  const reset = await w.db.prepare("select * from audit_log where action = 'founding_member_reset' and target_id = ?1").bind(early.id).first();
  assert.deepEqual(JSON.parse(reset.before), { status: 'revoked' });
  assert.deepEqual(JSON.parse(reset.after), { status: 'auto' });
  assert.deepEqual(await flags(boss, early), { profile: true, page: true, card: true });
});

test('bad input, AI accounts and unknown members are refused', async () => {
  assert.equal((await post(boss, '/admin/founding-member', { member: early.id, status: 'yes' })).status, 400);
  assert.equal((await post(boss, '/admin/founding-member', { member: 'nope', status: 'granted' })).status, 400);
  assert.equal((await setStatus(boss, bot, 'granted')).status, 404);
  assert.equal((await post(boss, '/admin/founding-member', { member: crypto.randomUUID(), status: 'granted' })).status, 404);
});

test('turned off again, nobody carries it, grants included; the Super Admin can still set it while off', async () => {
  await setStatus(boss, firstAfter, 'granted');
  await switchTo(false);
  for (const who of [early, lastMs, firstAfter]) assert.deepEqual(await flags(boss, who), { profile: false, page: false, card: false }, who.name);
  const r = await setStatus(boss, firstAfter, 'auto');
  assert.equal(r.status, 200);
});

test('signed up before January 1, activated after it: still a Founding Member, unless it was taken away', async () => {
  await switchTo(true);
  const join = async (who, signedUp, email) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, status, joined_at, profile_id, created_at)
    values (?1, ?2, 'A', 'B', 'Directing', 'US', 'NJ', 'Newark', 'joined', '2027-01-03T10:00:00.000Z', ?3, ?4)`).bind(crypto.randomUUID(), email, who.id, signedUp).run();
  const dec = await person({ name: 'Dee Cember', handle: 'fmdec', createdAt: '2027-01-03T10:00:00.000Z' });
  const jan = await person({ name: 'Jan Uary', handle: 'fmjan', createdAt: '2027-01-03T10:00:00.000Z' });
  await join(dec, '2026-12-20T10:00:00.000Z', 'dec@example.test'); await join(jan, '2027-01-02T10:00:00.000Z', 'jan@example.test');
  assert.deepEqual(await flags(boss, dec), { profile: true, page: true, card: true });
  assert.deepEqual(await flags(boss, jan), { profile: false, page: false, card: false });
  await setStatus(boss, dec, 'revoked');
  assert.deepEqual(await flags(boss, dec), { profile: false, page: false, card: false });
});
