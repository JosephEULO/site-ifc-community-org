// Beta Builder scorecard (migrations/0056_beta_builder_scorecard.sql, src/modules/builder.js). Off to start: nothing is
// recorded. On: points only after the team's review, from a ledger that can be reversed; a daily cap; no points for
// duplicates, spam or ideas not taken up; upvotes count once reviewed, ten per idea at most; levels give a badge, perks,
// and free membership time that waits for the Super Admin (approve or decline, audited); adjustments need a reason.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { POINTS, LEVELS, DAILY_CAP, UPVOTE_CAP } from '../src/modules/builder.js';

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
  // Reaching Beta Builder gives free time, pending, never applied.
  const pending = board.pending.filter((p) => p.profile_id === ann.id);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].kind, 'free_time');
  assert.equal(pending[0].detail, '30');
});

test('free membership time: the Super Admin approves or declines (audited); billing is untouched; decided once', async () => {
  const billing = async () => (await w.db.prepare('select (select count(*) from subscriptions) + (select count(*) from billing_customers) as n').first()).n;
  const before = await billing();
  const p = (await get(boss, '/admin/builder')).body.pending.find((x) => x.profile_id === ann.id);
  assert.equal((await post(mod, `/admin/builder/rewards/${p.id}`, { decision: 'approve' })).status, 403);
  assert.equal((await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'maybe' })).status, 400);
  const r = await post(boss, `/admin/builder/rewards/${p.id}`, { decision: 'approve', note: 'Thanks' });
  assert.equal(r.status, 200);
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
