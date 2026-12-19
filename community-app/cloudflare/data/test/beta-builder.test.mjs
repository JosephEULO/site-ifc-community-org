// Beta Builder scorecard (migrations/0056_beta_builder_scorecard.sql, src/modules/builder.js). Off to start: nothing is
// recorded. On: points only after the team's review, from a ledger that can be reversed; a daily cap; no points for
// duplicates, spam or ideas not taken up; upvotes count once reviewed, ten per idea at most; levels give a badge, perks,
// and N months on the reward path the member chooses (Emerging, Talent, Creator, Talent + Creator; never Studio) that wait for the Super Admin (approve or decline, audited), never past 12 months in all;
// adjustments need a reason. Participation (posts, helpful comments, best answers, RSVPs, check-ins) earns points within
// a cap per day of activity, read back from the community's tables, and is taken back when it no longer counts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { POINTS, LEVELS, DAILY_CAP, UPVOTE_CAP, PARTICIPATION, MAX_FREE_MONTHS, REWARD_PATHS } from '../src/modules/builder.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-bb' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `bb${n}@example.test`, `Builder ${n}`, `bbperson${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const bug = (extra = {}) => ({ category: 'broken', severity: 'minor', what_happened: 'The Save button does nothing.', where_seen: '/settings', device: 'Phone', steps: '1. Open settings', ...extra });
const total = async (who) => (await w.db.prepare('select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null').bind(who.id).first()).n;
const entries = async (who) => (await w.db.prepare('select count(*) as n from builder_points where profile_id = ?1').bind(who.id).first()).n;
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const fileBug = async (who, extra) => (await post(who, '/feedback/bugs', bug(extra))).body.id;
const confirm = (mod, id, extra = {}) => post(mod, `/feedback/bugs/${id}/triage`, { triage: 'confirmed', ...extra });

let boss; let mod; let ann; let ben; let cat;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  ann = await person();
  ben = await person();
  cat = await person();
  await switchTo('report_bug', true);
  await switchTo('bug_report_v2', true);
  await switchTo('feature_suggestions', true);
});
after(async () => { await w?.mf.dispose(); });

test('the rules are the owner’s', () => {
  assert.deepEqual({ ...POINTS }, { bug_confirmed: 10, serious: 15, first_reporter: 5, helpful: 3, idea_planned: 10, idea_done: 20, upvote: 1 });
  assert.equal(DAILY_CAP, 50);
  assert.equal(UPVOTE_CAP, 10);
  assert.deepEqual(LEVELS.map((l) => [l.id, l.points]), [['beta_tester', 25], ['beta_builder', 100], ['founding_builder', 250]]);
  // Paid access is earned: N months per level on the member's chosen path, never Studio, at most 12 months in all.
  assert.deepEqual([...REWARD_PATHS], ['emerging', 'talent', 'creator', 'talent_creator']);
  assert.equal(MAX_FREE_MONTHS, 12);
  assert.ok(LEVELS.every((l) => Number.isInteger(l.months) && l.months > 0 && !('tier' in l)));
  assert.ok(LEVELS.reduce((n, l) => n + l.months, 0) <= MAX_FREE_MONTHS);
  assert.deepEqual(Object.keys(PARTICIPATION), ['post', 'helping', 'best_answer', 'event_going', 'event_attended']);
  assert.ok(Object.values(PARTICIPATION).every((p) => p.points > 0 && p.perDay > 0));
});

test('off: nothing is recorded; the scorecard is empty and the prefs are refused', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'beta_builder_scorecard'").first()).enabled, 0);
  const id = await fileBug(ann);
  assert.equal((await confirm(mod, id)).status, 200);
  assert.equal(await entries(ann), 0);
  assert.equal((await get(ann, '/builder/me')).body, null);
  assert.deepEqual((await get(ann, '/builder/top')).body, []);
  assert.equal((await put(ann, '/builder/me/prefs', { hide_from_top: true })).status, 400);
});

let annBug;
test('on: a confirmed bug earns 10, +15 when it blocks, +5 as the original, +3 with the helpful tick; a member can’t triage', async () => {
  await switchTo('beta_builder_scorecard', true);
  annBug = await fileBug(ann, { severity: 'blocks_me' });
  assert.equal((await confirm(ann, annBug)).status, 403);
  assert.equal(await total(ann), 0, 'filing alone earns nothing');
  assert.equal((await confirm(mod, annBug, { helpful: true })).status, 200);
  assert.equal(await total(ann), 10 + 15 + 5 + 3);
  // Confirming again changes nothing.
  await confirm(mod, annBug, { helpful: true });
  assert.equal(await total(ann), 33);
  const card = (await get(ann, '/builder/me')).body;
  assert.equal(card.points, 33);
  assert.equal(card.level, 'beta_tester');
  assert.equal(card.next_level, 'beta_builder');
  assert.equal(card.to_next, 67);
  assert.equal(card.counts.confirmed, 2);
  assert.ok(card.rewards.some((r) => r.kind === 'badge' && r.level === 'beta_tester'));
  // The level's badge is in the badges system, and the member was told.
  assert.ok(await w.db.prepare("select 1 from member_badges where profile_id = ?1 and badge = 'beta_tester'").bind(ann.id).first());
  assert.ok((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'builder_points'").bind(ann.id).first()).n >= 1);
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'builder_level' and detail = 'beta_tester'").bind(ann.id).first()).n, 1);
});

test('duplicates, spam and not a bug earn nothing; changing a review takes the points back (reversed, not deleted)', async () => {
  const dup = await fileBug(ben);
  await post(mod, `/feedback/bugs/${dup}/triage`, { triage: 'duplicate', duplicate_of: annBug });
  const spam = await fileBug(ben);
  await post(mod, `/feedback/bugs/${spam}/triage`, { triage: 'spam' });
  assert.equal(await total(ben), 0);
  const later = await fileBug(ben);
  await confirm(mod, later);
  assert.equal(await total(ben), 15);
  await post(mod, `/feedback/bugs/${later}/triage`, { triage: 'not_a_bug' });
  assert.equal(await total(ben), 0);
  assert.equal(await entries(ben), 2, 'kept in the ledger, reversed');
});

test('ideas: Planned earns 10 and Done 20 more; upvotes count once reviewed, ten at most, never the author’s own', async () => {
  const idea = (await post(cat, '/suggestions', { area: 'feed', title: 'Pinned posts', body: 'Keep one on top.' })).body.id;
  const voters = [];
  for (let i = 0; i < 12; i += 1) voters.push(await person());
  for (const v of voters) await post(v, `/suggestions/${idea}/vote`, { on: true });
  assert.equal(await total(cat), 0, 'not reviewed yet');
  await post(mod, `/suggestions/${idea}/status`, { status: 'under_review' });
  assert.equal(await total(cat), UPVOTE_CAP);
  await post(mod, `/suggestions/${idea}/status`, { status: 'planned' });
  assert.equal(await total(cat), UPVOTE_CAP + 10);
  await post(mod, `/suggestions/${idea}/status`, { status: 'done' });
  assert.equal(await total(cat), UPVOTE_CAP + 10 + 20);
  // Taking votes back under the cap takes those points back.
  for (const v of voters.slice(0, 5)) await post(v, `/suggestions/${idea}/vote`, { on: false });
  assert.equal(await total(cat), 7 + 30);
  // Spam takes everything back.
  await post(mod, `/suggestions/${idea}/triage`, { triage: 'spam' });
  assert.equal(await total(cat), 0);
});

test(`at most ${DAILY_CAP} points a day from feedback`, async () => {
  const dan = await person();
  for (let i = 0; i < 3; i += 1) {
    const id = await fileBug(dan, { severity: 'blocks_me' });
    await confirm(mod, id, { helpful: true });
  }
  assert.equal(await total(dan), DAILY_CAP);
});

test('Top Builders: names, points and levels; members can leave it', async () => {
  const top = (await get(ben, '/builder/top')).body;
  assert.ok(top.some((t) => t.profile_id === ann.id && t.points === 33 && t.level === 'beta_tester'));
  assert.ok(!('email' in top[0]));
  assert.equal((await put(ann, '/builder/me/prefs', { hide_from_top: true })).status, 200);
  assert.ok(!(await get(ben, '/builder/top')).body.some((t) => t.profile_id === ann.id));
  assert.equal((await get(ann, '/builder/me')).body.hide_from_top, true);
});

test('Super Admin: leaderboard; adjust needs a reason (audited); members and moderators can’t', async () => {
  assert.equal((await get(mod, '/admin/builder')).status, 403);
  assert.equal((await post(ann, '/admin/builder/adjust', { profile_id: ann.id, points: 100, reason: 'x' })).status, 403);
  assert.equal((await post(boss, '/admin/builder/adjust', { profile_id: ann.id, points: 70 })).status, 400, 'no reason');
  assert.equal((await post(boss, '/admin/builder/adjust', { profile_id: ann.id, points: 0, reason: 'x' })).status, 400);
  const r = await post(boss, '/admin/builder/adjust', { profile_id: ann.id, points: 70, reason: 'Found the sign-in bug at the meetup' });
  assert.equal(r.status, 200);
  assert.equal(r.body.points, 103);
  assert.equal(await auditCount('builder_adjust'), 1);
  const board = (await get(boss, '/admin/builder')).body;
  assert.ok(board.board.some((b) => b.profile_id === ann.id && b.points === 103 && b.level === 'beta_builder' && b.hidden === true));
  // Each level gives N months, pending, never applied; on no path until the member chooses one.
  const pending = board.pending.filter((p) => p.profile_id === ann.id);
  assert.deepEqual(pending.map((p) => [p.level, p.kind, p.path, p.months]), [['beta_tester', 'free_time', null, 1], ['beta_builder', 'free_time', null, 3]]);
});

test('Super Admin: one member’s entries (GET /admin/builder/:profile_id/entries); others can’t; a bad id is refused', async () => {
  const r = await get(boss, `/admin/builder/${ann.id}/entries`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(Array.isArray(r.body) && r.body.length > 0 && r.body.every((e) => typeof e.points === 'number'));
  assert.ok(r.body.some((e) => e.points === 70 && e.note === 'Found the sign-in bug at the meetup'), JSON.stringify(r.body.map((e) => [e.points, e.reason, e.note])));
  assert.equal((await get(mod, `/admin/builder/${ann.id}/entries`)).status, 403);
  assert.equal((await get(boss, '/admin/builder/not-an-id/entries')).status, 400);
});

test('free membership time: the Super Admin approves or declines (audited); billing is untouched; decided once', async () => {
  const billing = async () => (await w.db.prepare('select (select count(*) from subscriptions) + (select count(*) from billing_customers) as n').first()).n;
  const before = await billing();
  const p = (await get(boss, '/admin/builder')).body.pending.find((x) => x.profile_id === ann.id);
  assert.equal((await post(mod, `/admin/builder/rewards/${p.id}`, { decision: 'approve' })).status, 403);
  assert.equal((await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'maybe' })).status, 400);
  assert.equal((await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'approve' })).status, 400, 'no reward path chosen yet');
  // The member chooses their reward path (never Studio), and can change it; pending rewards follow.
  assert.equal((await put(ann, '/builder/me/prefs', { reward_path: 'studio' })).status, 400);
  assert.equal((await put(ann, '/builder/me/prefs', { reward_path: 'talent' })).body.reward_path, 'talent');
  assert.equal((await put(ann, '/builder/me/prefs', { reward_path: 'talent_creator' })).body.hide_from_top, true, 'other prefs kept');
  assert.deepEqual((await get(boss, '/admin/builder')).body.pending.filter((x) => x.profile_id === ann.id).map((x) => x.path), ['talent_creator', 'talent_creator']);
  const r = await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'approve', note: 'Thanks' });
  assert.equal(r.status, 200);
  await put(ann, '/builder/me/prefs', { reward_path: 'emerging' });
  const mine = (await get(ann, '/builder/me')).body;
  assert.equal(mine.reward_path, 'emerging');
  assert.deepEqual(mine.reward_paths, ['emerging', 'talent', 'creator', 'talent_creator']);
  assert.deepEqual(mine.rewards.filter((x) => x.kind === 'free_time').map((x) => [x.status, x.path]), [['approved', 'talent_creator'], ['pending', 'emerging']], 'a decided reward keeps its path');
  assert.equal(r.body.status, 'approved');
  assert.equal((await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'decline' })).status, 400, 'already decided');
  assert.equal(await auditCount('builder_reward_approve'), 1);
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'builder_reward' and detail = 'approved'").bind(ann.id).first()).n, 1);
  assert.equal(await billing(), before, 'no billing change');
});

test('a Super Admin can reverse one entry with a reason (audited)', async () => {
  const e = await w.db.prepare("select id from builder_points where profile_id = ?1 and reason = 'helpful' and reversed_at is null").bind(ann.id).first();
  assert.equal((await post(boss, `/admin/builder/entries/${e.id}/reverse`, {})).status, 400);
  assert.equal((await post(boss, `/admin/builder/entries/${e.id}/reverse`, { reason: 'Steps were copied from another report' })).status, 200);
  assert.equal(await total(ann), 100);
  assert.equal(await auditCount('builder_reverse'), 1);
  // Levels already reached are kept, like every badge.
  assert.equal((await get(ann, '/builder/me')).body.level, 'beta_builder');
});

// Participation -------------------------------------------------------------------------------------------------------

const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
async function postBy(who, at = daysAgo(0)) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', 'Hello', ?3)").bind(id, who.id, at).run();
  return id;
}
async function commentBy(who, postId, at = daysAgo(0)) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into comments (id, post_id, author_id, body, created_at) values (?1, ?2, ?3, 'Try this', ?4)").bind(id, postId, who.id, at).run();
  return id;
}
async function eventAt(at = daysAgo(-3)) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values (?1, 'Table read', 'meetup', ?2, 'Studio A-7', 'A read')").bind(id, at).run();
  return id;
}
const part = async (who) => (await w.db.prepare("select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null and source_kind in ('post', 'comment', 'event')").bind(who.id).first()).n;

test('participation: posts, helping others, best answers, RSVPs and check-ins earn points within a cap per day', async () => {
  const dee = await person();
  for (let i = 0; i < 4; i += 1) await postBy(dee);
  const deePost = await postBy(dee, daysAgo(1));
  await commentBy(dee, deePost); // on her own post: not helping others
  const annPost = await postBy(ann);
  await commentBy(dee, annPost);
  const answer = await commentBy(dee, annPost);
  await w.db.prepare('update posts set best_answer_id = ?2 where id = ?1').bind(annPost, answer).run();
  const ev = await eventAt();
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going')").bind(ev, dee.id).run();
  const past = await eventAt(daysAgo(1));
  await w.db.prepare("insert into event_checkins (id, event_id, profile_id, checked_in_at, source) values (?1, ?2, ?3, ?4, 'site')").bind(crypto.randomUUID(), past, dee.id, daysAgo(1)).run();
  await postBy(dee, daysAgo(45)); // older than the lookback: never counted
  const card = (await get(dee, '/builder/me')).body;
  const P = PARTICIPATION;
  // 3 of today's 4 posts (cap) + yesterday's post; 2 helping comments (the answer is one too); the best answer; Going; the check-in.
  const expected = 4 * P.post.points + 2 * P.helping.points + P.best_answer.points + P.event_going.points + P.event_attended.points;
  assert.equal(card.points, expected);
  assert.deepEqual(card.participation, { post: 4, helping: 2, best_answer: 1, event_going: 1, event_attended: 1 });
  assert.equal(card.participation_points, expected);
  assert.equal(card.max_free_months, 12);
  // Opening it again adds nothing.
  assert.equal((await get(dee, '/builder/me')).body.points, expected);
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'builder_points'").bind(dee.id).first()).n, 0, 'no daily notification for participation');

  // A trashed post is taken back; today's fourth post now fits under the cap. Changing Going takes that point back.
  const counted = await w.db.prepare("select source_id from builder_points where profile_id = ?1 and reason = 'post' and earned_on = ?2 and reversed_at is null limit 1").bind(dee.id, daysAgo(0).slice(0, 10)).first();
  await w.db.prepare('update posts set trashed_at = ?2 where id = ?1').bind(counted.source_id, daysAgo(0)).run();
  await w.db.prepare("update event_rsvps set status = 'interested' where event_id = ?1 and profile_id = ?2").bind(ev, dee.id).run();
  assert.equal((await get(dee, '/builder/me')).body.points, expected - P.event_going.points);
  assert.equal((await w.db.prepare("select count(*) as n from builder_points where profile_id = ?1 and reversed_at is not null").bind(dee.id).first()).n, 2, 'reversed, not deleted');

  // An entry the Super Admin reverses by hand is never given again.
  const chk = await w.db.prepare("select id from builder_points where profile_id = ?1 and reason = 'event_attended' and reversed_at is null").bind(dee.id).first();
  assert.equal((await post(boss, `/admin/builder/entries/${chk.id}/reverse`, { reason: 'Checked in for a friend' })).status, 200);
  assert.equal((await get(dee, '/builder/me')).body.points, expected - P.event_going.points - P.event_attended.points);
});

test('participation: the daily job counts members who were active without opening their scorecard; nothing while off', async () => {
  const eve = await person();
  await postBy(eve);
  await switchTo('beta_builder_scorecard', false);
  let r = await post(boss, '/senders/run', { cron: '0 9 * * *' });
  assert.ok(r.body.jobs.some((j) => j.job === 'builder-participation' && j.status === 200));
  assert.equal(await part(eve), 0, 'off: nothing');
  await switchTo('beta_builder_scorecard', true);
  r = await post(boss, '/senders/run', { cron: '0 9 * * *' });
  assert.ok(r.body.jobs.some((j) => j.job === 'builder-participation' && j.status === 200));
  assert.equal(await part(eve), PARTICIPATION.post.points);
});

test('free membership time never passes 12 months in all, whatever the levels add up to', async () => {
  const fay = await person();
  // Already holds 12 months from an earlier decision (pending), so reaching every level adds none.
  await w.db.prepare("insert into builder_rewards (id, profile_id, level, kind, path, months, status, created_at) values (?1, ?2, 'beta_tester', 'free_time', 'talent', 12, 'pending', ?3)")
    .bind(crypto.randomUUID(), fay.id, daysAgo(1)).run();
  assert.equal((await post(boss, '/admin/builder/adjust', { profile_id: fay.id, points: 300, reason: 'Ran the beta test day' })).status, 200);
  const months = (await w.db.prepare("select coalesce(sum(months), 0) as n, count(*) as c from builder_rewards where profile_id = ?1 and kind = 'free_time'").bind(fay.id).first());
  assert.equal(months.n, 12);
  assert.equal(months.c, 1);
  assert.equal((await w.db.prepare("select count(*) as n from builder_rewards where profile_id = ?1 and kind = 'badge'").bind(fay.id).first()).n, 3, 'badges still given');
  // A member who reaches every level from nothing gets each level's months, 12 in all at most.
  const gus = await person();
  await post(boss, '/admin/builder/adjust', { profile_id: gus.id, points: 300, reason: 'Ran the beta test day' });
  const g = (await w.db.prepare("select coalesce(sum(months), 0) as n from builder_rewards where profile_id = ?1 and kind = 'free_time'").bind(gus.id).first()).n;
  assert.equal(g, Math.min(MAX_FREE_MONTHS, LEVELS.reduce((n, l) => n + l.months, 0)));
});

test('no self-triage: a moderator can’t review their own bug or idea; a Super Admin can, but earns no points for it', async () => {
  await switchTo('beta_builder_scorecard', true);
  const sourcePoints = async (who, id) => (await w.db.prepare('select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and source_id = ?2 and reversed_at is null').bind(who.id, id).first()).n;
  const mod2 = await person('moderator');
  const boss2 = await person('super_admin');
  const dee = await person();
  // Bugs: the moderator's own report is refused; another moderator's review earns it as usual.
  const modBug = await fileBug(mod2);
  assert.equal((await confirm(mod2, modBug)).status, 403);
  assert.equal(await sourcePoints(mod2, modBug), 0);
  assert.equal((await confirm(mod, modBug)).status, 200);
  assert.ok(await sourcePoints(mod2, modBug) > 0, 'reviewed by someone else, it earns');
  // The Super Admin may triage their own report, but it earns nothing, and re-triaging it takes back what it had.
  const bossBug = await fileBug(boss2);
  assert.equal((await confirm(mod, bossBug)).status, 200);
  assert.ok(await sourcePoints(boss2, bossBug) > 0);
  assert.equal((await confirm(boss2, bossBug, { helpful: true })).status, 200);
  assert.equal(await sourcePoints(boss2, bossBug), 0, 'no points for their own report');
  // Ideas: the moderator can't change their own idea's status or triage.
  const modIdea = (await post(mod2, '/suggestions', { area: 'feed', title: 'Own idea', body: 'Mine.' })).body.id;
  assert.equal((await post(mod2, `/suggestions/${modIdea}/status`, { status: 'planned' })).status, 403);
  assert.equal((await post(mod2, `/suggestions/${modIdea}/triage`, { triage: 'spam' })).status, 403);
  assert.equal(await sourcePoints(mod2, modIdea), 0);
  // The Super Admin marks their own idea Planned and Done: nothing, not even after others upvote it.
  const bossIdea = (await post(boss2, '/suggestions', { area: 'feed', title: 'Boss idea', body: 'Also mine.' })).body.id;
  assert.equal((await post(boss2, `/suggestions/${bossIdea}/status`, { status: 'done' })).status, 200);
  await post(dee, `/suggestions/${bossIdea}/vote`, { on: true });
  assert.equal(await sourcePoints(boss2, bossIdea), 0, 'no points for their own idea');
});
