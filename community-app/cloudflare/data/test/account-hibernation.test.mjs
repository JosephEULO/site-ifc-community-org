// Account hibernation (migrations/0058_account_hibernation.sql, src/modules/hibernation.js). Off to start: activity is
// recorded, but nobody is warned or hidden. On: a member inactive for INACTIVE_DAYS is warned WARN_DAYS_BEFORE days
// ahead (notification and email), then hibernated: hidden from the directory, search, profile pages and Top Builders
// for everyone but staff and themselves, data kept. Signing in again wakes the account. Staff, AI and demo accounts are
// never hibernated. The Super Admin sees counts and can exempt or wake a member (audited).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { INACTIVE_DAYS, WARN_DAYS_BEFORE } from '../src/modules/hibernation.js';

const DAY = 86400e3;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
let w;
let n = 0;
async function person(role = 'member', { lastActiveDaysAgo = null } = {}) {
  const id = crypto.randomUUID();
  const handle = `hbperson${++n}`;
  const token = 'tok-hb' + String(n).padStart(4, '0') + 'h'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, '', ?6)")
      .bind(id, `${handle}@example.test`, `Sleepy ${n}`, handle, role, ago(lastActiveDaysAgo ?? 1)),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at, created_at) values (?1, ?2, ?3, ?4)')
      .bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString(), ago(lastActiveDaysAgo ?? 1)),
    ...(lastActiveDaysAgo === null ? [] : [w.db.prepare('insert into member_activity (profile_id, last_active_at, updated_at) values (?1, ?2, ?2)').bind(id, ago(lastActiveDaysAgo))]),
  ]);
  return { id, token, handle };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const activity = (who) => w.db.prepare('select * from member_activity where profile_id = ?1').bind(who.id).first();
const runDaily = async (boss) => (await post(boss, '/senders/run', { cron: '0 9 * * *' })).body.jobs.find((j) => j.job === 'account-hibernation');
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const inDirectory = async (viewer, who) => (await post(viewer, '/members/find', { query: who.handle })).body.some((c) => c.id === who.id);
const inSearch = async (viewer, who) => ((await get(viewer, `/search?q=${who.handle}`)).body.members ?? []).some((m) => m.id === who.id);

let boss; let mod; let ann; let old; let oldMod;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  ann = await person();
  old = await person('member', { lastActiveDaysAgo: INACTIVE_DAYS + 10 });
  oldMod = await person('moderator', { lastActiveDaysAgo: INACTIVE_DAYS + 10 });
});
after(async () => { await w?.mf.dispose(); });

test('the rules: 60 days, warned 7 days before', () => {
  assert.equal(INACTIVE_DAYS, 60);
  assert.equal(WARN_DAYS_BEFORE, 7);
});

test('off: signing in writes nothing extra (no seen_on, no activity row), and nobody is warned or hidden', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'account_hibernation'").first()).enabled, 0);
  assert.equal((await get(ann, '/viewer')).status, 200);
  assert.equal((await get(ann, '/viewer')).status, 200);
  assert.equal(await activity(ann), null, 'no member_activity write while off');
  const seen = await w.db.prepare('select seen_on from sessions where profile_id = ?1').bind(ann.id).first();
  assert.equal(seen.seen_on, null, 'no seen_on write while off');
  const job = await runDaily(boss);
  assert.equal(job.status, 200);
  assert.equal((await activity(old)).warned_at, null);
  assert.equal(await inDirectory(ann, old), true);
  assert.equal((await get(boss, '/admin/hibernation')).body.on, false);
});

test('on: activity is recorded once a day per session', async () => {
  await switchTo('account_hibernation', true);
  assert.equal((await get(ann, '/viewer')).status, 200);
  const a = await activity(ann);
  assert.ok(a && a.last_active_at.slice(0, 10) === new Date().toISOString().slice(0, 10), 'today is recorded');
  const seen = await w.db.prepare('select seen_on from sessions where profile_id = ?1').bind(ann.id).first();
  assert.equal(seen.seen_on, new Date().toISOString().slice(0, 10));
  await w.db.prepare("update member_activity set last_active_at = '2000-01-01T00:00:00.000Z' where profile_id = ?1").bind(ann.id).run();
  await get(ann, '/viewer');
  assert.equal((await activity(ann)).last_active_at, '2000-01-01T00:00:00.000Z', 'at most once a day per session');
  await w.db.prepare('update member_activity set last_active_at = ?2 where profile_id = ?1').bind(ann.id, ago(0)).run();
});

test('switch-on grace: the first runs after turning it on warn and email nobody, however long members were away', async () => {
  const warnings = async () => (await w.db.prepare("select count(*) as n from email_outbox where template = 'hibernation_warning'").first()).n;
  const before = await warnings();
  // Turned on by hand in the database, with no time: this run records one and warns nobody.
  await switchTo('account_hibernation', true);
  const first = await runDaily(boss);
  assert.equal(first.status, 200);
  assert.ok((await w.db.prepare("select updated_at from community_modules where id = 'account_hibernation'").first()).updated_at, 'switch-on time recorded');
  assert.equal((await activity(old)).warned_at ?? null, null);
  // Turned off and on again in Admin › Modules (the usual way): the grace counts from that moment.
  assert.equal((await post(boss, '/admin/modules/account_hibernation', { on: false })).status, 200);
  assert.equal((await post(boss, '/admin/modules/account_hibernation', { on: true })).status, 200);
  await runDaily(boss);
  assert.equal(await warnings(), before, 'no warning email on the first runs');
  assert.equal((await w.db.prepare("select count(*) as n from notifications where kind = 'hibernation_warning'").first()).n, 0);
  assert.equal((await activity(old))?.warned_at ?? null, null, 'away 70 days, but on for less than 53: not warned');
});

test('on: an inactive member is warned first (notification and email), never hibernated without the warning', async () => {
  // On since long enough that the grace has run out: inactivity is warned as before.
  await switchTo('account_hibernation', true);
  await w.db.prepare("update community_modules set updated_at = ?1 where id = 'account_hibernation'").bind(ago(INACTIVE_DAYS + 30)).run();
  await runDaily(boss);
  const a = await activity(old);
  assert.ok(a.warned_at, 'warned');
  assert.equal(a.hibernated_at, null, 'not yet hibernated');
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'hibernation_warning'").bind(old.id).first()).n, 1);
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where profile_id = ?1 and template = 'hibernation_warning'").bind(old.id).first()).n, 1);
  // Running again the same week sends nothing more.
  await runDaily(boss);
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where profile_id = ?1 and template = 'hibernation_warning'").bind(old.id).first()).n, 1);
  assert.equal((await activity(old)).hibernated_at, null);
  // Staff are never warned; recently active members aren't either.
  assert.equal((await activity(oldMod)).warned_at, null);
  assert.equal((await activity(ann)).warned_at, null);
});

test(`${WARN_DAYS_BEFORE} days after the warning, still inactive: hibernated, hidden from others, data kept`, async () => {
  await w.db.prepare('update member_activity set warned_at = ?2 where profile_id = ?1').bind(old.id, ago(WARN_DAYS_BEFORE + 1)).run();
  await runDaily(boss);
  assert.ok((await activity(old)).hibernated_at, 'hibernated');
  assert.equal(await inDirectory(ann, old), false, 'not in the directory');
  assert.equal(await inSearch(ann, old), false, 'not in search');
  assert.equal((await get(ann, `/profiles/${old.id}`)).status, 404);
  assert.equal((await get(ann, `/profile-page/${old.handle}`)).body, null);
  // Staff still see them; their profile row is untouched.
  assert.equal(await inDirectory(mod, old), true);
  assert.equal((await get(mod, `/profiles/${old.id}`)).status, 200);
  assert.ok(await w.db.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(old.id).first(), 'kept');
  // The faces on an event's "who's going" leave them out; the count still includes them.
  const ev = crypto.randomUUID();
  await w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values (?1, 'Table read', 'meetup', ?2, 'Studio A-7', 'A read')").bind(ev, new Date(Date.now() + 3 * DAY).toISOString()).run();
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going')").bind(ev, old.id).run();
  const seen = (await get(ann, `/events/${ev}/attendance`)).body;
  assert.equal(seen.going, 1);
  assert.equal(seen.goingPeople.some((p) => p.id === old.id), false);
  assert.equal((await get(mod, `/events/${ev}/attendance`)).body.goingPeople.some((p) => p.id === old.id), true);
  // Top Builders leaves them out too.
  await switchTo('beta_builder_scorecard', true);
  await w.db.prepare("insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at) values (?1, ?2, 'adjust', null, 'adjust', 40, ?3)")
    .bind(crypto.randomUUID(), old.id, ago(80)).run();
  assert.equal((await get(ann, '/builder/top')).body.some((t) => t.profile_id === old.id), false);
  assert.equal((await get(mod, '/builder/top')).body.some((t) => t.profile_id === old.id), true);
  const board = (await get(boss, '/admin/hibernation')).body;
  assert.equal(board.on, true);
  assert.ok(board.counts.hibernated >= 1);
  assert.ok(board.hibernated.some((m) => m.profile_id === old.id));
});

test('signing in again wakes the account at once', async () => {
  assert.equal((await get(old, '/viewer')).status, 200);
  const a = await activity(old);
  assert.equal(a.hibernated_at, null);
  assert.equal(a.warned_at, null);
  assert.equal(await auditCount('hibernation_woke'), 1);
  assert.equal(await inDirectory(ann, old), true);
  assert.equal((await get(ann, `/profiles/${old.id}`)).status, 200);
});

test('Super Admin: exempt (reason required) and wake, both audited; others can’t', async () => {
  const sam = await person('member', { lastActiveDaysAgo: INACTIVE_DAYS + 30 });
  assert.equal((await get(mod, '/admin/hibernation')).status, 403);
  assert.equal((await post(ann, `/admin/hibernation/${sam.id}/exempt`, { exempt: true, reason: 'x' })).status, 403);
  assert.equal((await post(boss, `/admin/hibernation/${sam.id}/exempt`, { exempt: true })).status, 400, 'no reason');
  assert.equal((await post(boss, `/admin/hibernation/${sam.id}/exempt`, { exempt: true, reason: 'On a long shoot abroad' })).status, 200);
  assert.equal(await auditCount('hibernation_exempt'), 1);
  await runDaily(boss);
  assert.equal((await activity(sam)).warned_at, null, 'exempt: never warned');
  assert.equal((await post(boss, `/admin/hibernation/${sam.id}/exempt`, { exempt: false, reason: 'Back home' })).status, 200);
  assert.equal(await auditCount('hibernation_unexempt'), 1);
  await runDaily(boss);
  assert.ok((await activity(sam)).warned_at, 'warned once no longer exempt');
  await w.db.prepare('update member_activity set warned_at = ?2 where profile_id = ?1').bind(sam.id, ago(WARN_DAYS_BEFORE + 1)).run();
  await runDaily(boss);
  assert.ok((await activity(sam)).hibernated_at);
  assert.equal((await post(boss, `/admin/hibernation/${ann.id}/wake`)).status, 400, 'not hibernated');
  assert.equal((await post(boss, `/admin/hibernation/${sam.id}/wake`)).status, 200);
  assert.equal(await auditCount('hibernation_wake'), 1);
  assert.equal((await activity(sam)).hibernated_at, null);
  assert.equal(await inDirectory(ann, sam), true);
});

test('a warning from before the switch was last turned on does not count: the member is warned afresh, not hibernated', async () => {
  const stale = await person('member', { lastActiveDaysAgo: INACTIVE_DAYS + 40 });
  // Warned, then the switch went off and on again (its latest turn-on is after that warning), long enough ago that the
  // grace has run out.
  await w.db.prepare('update member_activity set warned_at = ?2 where profile_id = ?1').bind(stale.id, ago(INACTIVE_DAYS + 25)).run();
  await switchTo('account_hibernation', true);
  await w.db.prepare("update community_modules set updated_at = ?1 where id = 'account_hibernation'").bind(ago(INACTIVE_DAYS + 20)).run();
  const emails = async () => (await w.db.prepare("select count(*) as n from email_outbox where profile_id = ?1 and template = 'hibernation_warning'").bind(stale.id).first()).n;
  await runDaily(boss);
  const a = await activity(stale);
  assert.equal(a.hibernated_at, null, 'not hibernated on the old warning');
  assert.ok(a.warned_at > ago(1), 'warned again, now');
  assert.equal(await emails(), 1, 'with a fresh warning email');
  // A week after the fresh warning, still away: hibernated as usual.
  await w.db.prepare('update member_activity set warned_at = ?2 where profile_id = ?1').bind(stale.id, ago(WARN_DAYS_BEFORE + 1)).run();
  await runDaily(boss);
  assert.ok((await activity(stale)).hibernated_at, 'hibernated after the fresh warning');
});

test('saving the switch on while it is already on keeps its turn-on time, so earlier warnings still count', async () => {
  const away = await person('member', { lastActiveDaysAgo: INACTIVE_DAYS + 40 });
  await switchTo('account_hibernation', true);
  const turnedOn = ago(INACTIVE_DAYS + 20);
  await w.db.prepare("update community_modules set updated_at = ?1 where id = 'account_hibernation'").bind(turnedOn).run();
  // Warned after that turn-on, a week and a day ago.
  await w.db.prepare('update member_activity set warned_at = ?2 where profile_id = ?1').bind(away.id, ago(WARN_DAYS_BEFORE + 1)).run();
  // A stale page or an Undo saves on→on.
  assert.equal((await post(boss, '/admin/modules/account_hibernation', { on: true })).status, 200);
  const sw = await w.db.prepare("select enabled, updated_at from community_modules where id = 'account_hibernation'").first();
  assert.equal(sw.enabled, 1);
  assert.equal(sw.updated_at, turnedOn, 'updated_at unchanged by an on→on save');
  const emails = async () => (await w.db.prepare("select count(*) as n from email_outbox where profile_id = ?1 and template = 'hibernation_warning'").bind(away.id).first()).n;
  await runDaily(boss);
  assert.ok((await activity(away)).hibernated_at, 'the existing warning still counts: hibernated on schedule');
  assert.equal(await emails(), 0, 'no second warning email');
});
