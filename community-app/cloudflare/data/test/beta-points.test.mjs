// Beta points ledger (migrations/0059_beta_points.sql, src/modules/betaPoints.js, src/modules/betaRules.js; owner,
// Dec 2026, docs/beta/BETA-PROGRAM.md). Switch beta_points needs beta_builder_scorecard on and starts off. On: testing
// earns Beta points by the approved rules; the best multiplier (this phase's device, a bug bash, the release candidate,
// a weekly streak) raises testing points; community activity and upvotes never count toward Beta points; the earlier
// levels and months are not given. The Super Admin moves phases and announces bug bashes, each audited.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import {
  BETA_POINTS, BOOSTS, COMMUNITY_REASONS, TO_TEST_DAILY_CAP, bestBoost, boosted, defaultLevel, deviceClass, phaseOn, streakHolds, toTestRoom,
} from '../src/modules/betaRules.js';

// The rules, on their own ------------------------------------------------------------------------------------------

test('the points and multipliers are the owner’s approved ones', () => {
  assert.deepEqual({ ...BETA_POINTS }, {
    bug_minor: 5, bug_major: 10, bug_critical: 20, helpful: 3, bug_duplicate: 1, fix_checked: 2,
    idea_accepted: 5, idea_shipped: 5, to_test_done: 2, to_test_untested: 2, phase_complete: 10,
  });
  assert.deepEqual({ ...BOOSTS }, { phase_focus: 2, bug_bash: 2, release_candidate: 2, streak: 1.5 });
  assert.equal(TO_TEST_DAILY_CAP, 20);
  for (const r of ['post', 'helping', 'best_answer', 'event_going', 'event_attended', 'upvote']) assert.ok(COMMUNITY_REASONS.includes(r));
});

test('device kinds are read from what members type', () => {
  assert.equal(deviceClass('iPhone 15'), 'mobile');
  assert.equal(deviceClass('Android phone'), 'mobile');
  assert.equal(deviceClass('Android tablet'), 'tablet');
  assert.equal(deviceClass('iPad Air'), 'tablet');
  assert.equal(deviceClass('Windows laptop, Chrome'), 'desktop');
  assert.equal(deviceClass('MacBook Pro'), 'desktop');
  assert.equal(deviceClass(''), null);
  assert.equal(deviceClass('my thing'), null);
});

test('the bug level falls back on the member’s answer; critical is the team’s call', () => {
  assert.equal(defaultLevel('minor'), 'minor');
  assert.equal(defaultLevel('annoying'), 'major');
  assert.equal(defaultLevel('blocks_me'), 'major');
  assert.equal(defaultLevel(null), 'minor');
});

const PHASES = [
  { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
  { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
  { id: 'tablet', device: 'tablet', starts_on: '2027-03-15', ends_on: '2027-04-04' },
  { id: 'release_candidate', device: null, starts_on: '2027-04-05', ends_on: '2027-04-18' },
];

test('only the highest multiplier applies, and only to testing', () => {
  const desktop = phaseOn(PHASES, '2027-01-10');
  assert.equal(desktop.id, 'desktop');
  assert.equal(phaseOn(PHASES, '2026-12-31'), null);
  assert.deepEqual(bestBoost({ reason: 'bug_minor', phase: desktop, device: 'desktop' }), { boost: 'phase_focus', factor: 2 });
  assert.deepEqual(bestBoost({ reason: 'bug_minor', phase: desktop, device: 'mobile' }), { boost: null, factor: 1 });
  assert.deepEqual(bestBoost({ reason: 'bug_minor', phase: desktop, device: 'mobile', streak: true }), { boost: 'streak', factor: 1.5 });
  // Phase focus and a streak together: ×2, never ×3.
  assert.deepEqual(bestBoost({ reason: 'to_test_done', phase: desktop, device: 'desktop', streak: true, inBugBash: true }), { boost: 'phase_focus', factor: 2 });
  assert.deepEqual(bestBoost({ reason: 'bug_major', phase: phaseOn(PHASES, '2027-04-10'), device: null }), { boost: 'release_candidate', factor: 2 });
  // Never raised: duplicates, ideas, finishing a phase.
  for (const reason of ['bug_duplicate', 'idea_accepted', 'idea_shipped', 'phase_complete', 'adjust']) {
    assert.deepEqual(bestBoost({ reason, phase: desktop, device: 'desktop', inBugBash: true, streak: true }), { boost: null, factor: 1 });
  }
  assert.equal(boosted(5, 1.5), 8);
  assert.equal(boosted(20, 2), 40);
});

test('a streak needs a test in every full week of the phase so far', () => {
  const p = PHASES[0];
  assert.equal(streakHolds(p, '2027-01-05', new Set(['2027-01-02'])), false, 'no full week yet');
  assert.equal(streakHolds(p, '2027-01-09', new Set(['2027-01-02'])), true);
  assert.equal(streakHolds(p, '2027-01-16', new Set(['2027-01-02'])), false, 'missed the second week');
  assert.equal(streakHolds(p, '2027-01-16', new Set(['2027-01-02', '2027-01-14'])), true);
  assert.equal(streakHolds(null, '2027-01-16', new Set()), false);
});

test('To test points stop at 20 a day', () => {
  assert.equal(toTestRoom(0), 20);
  assert.equal(toTestRoom(16), 4);
  assert.equal(toTestRoom(25), 0);
});

// The ledger, in the Worker ----------------------------------------------------------------------------------------

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-bp' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `bp${n}@example.test`, `Tester ${n}`, `bptester${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const fileBug = async (who, extra = {}) => (await post(who, '/feedback/bugs', {
  category: 'broken', severity: 'minor', what_happened: 'The Save button does nothing.', where_seen: '/settings', device: 'iPhone 15', steps: '1. Open settings', ...extra,
})).body.id;
const triage = (mod, id, body) => post(mod, `/feedback/bugs/${id}/triage`, body);
const live = async (who, reason) => (await w.db.prepare('select * from builder_points where profile_id = ?1 and reason = ?2 and reversed_at is null').bind(who.id, reason).all()).results;
const beta = async (who) => (await get(who, '/builder/me')).body.points;
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const setPhases = (list) => w.db.batch(list.map(([id, from, to]) => w.db.prepare('update beta_phases set starts_on = ?2, ends_on = ?3 where id = ?1').bind(id, from, to)));
const FUTURE = [['release_candidate', '2099-04-05', '2099-04-18'], ['tablet', '2099-03-15', '2099-04-04'], ['mobile', '2099-02-01', '2099-03-14'], ['desktop', '2099-01-01', '2099-01-31']];

let boss; let mod; let ann; let ben; let cal;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  ann = await person();
  ben = await person();
  cal = await person();
  for (const id of ['report_bug', 'bug_report_v2', 'feature_suggestions', 'beta_builder_scorecard']) await switchTo(id, true);
  await setPhases(FUTURE); // no phase today: no phase multiplier until a test sets one
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off, the four phases, and keeps the ledger’s earlier entries working', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'beta_points'").first()).enabled, 0);
  const seeded = (await w.db.prepare("select count(*) as n from beta_phases").first()).n;
  assert.equal(seeded, 4);
});

test('off: the earlier rules still apply (a blocking bug earns 10 + 15 + 5)', async () => {
  const id = await fileBug(ann, { severity: 'blocks_me' });
  assert.equal((await triage(mod, id, { triage: 'confirmed' })).status, 200);
  assert.equal(await beta(ann), 30);
  assert.equal((await get(ann, '/builder/me')).body.rules, '2026');
});

test('on: needs Pilot Builder points on too', async () => {
  await switchTo('beta_points', true);
  await switchTo('beta_builder_scorecard', false);
  const id = await fileBug(ben);
  await triage(mod, id, { triage: 'confirmed' });
  assert.equal((await live(ben, 'bug_minor')).length, 0);
  await switchTo('beta_builder_scorecard', true);
});

test('on: a confirmed bug earns by its level; the team can say critical; changing it takes the old level back', async () => {
  const id = await fileBug(ben, { severity: 'annoying' });
  assert.equal((await triage(mod, id, { triage: 'confirmed', level: 'mega' })).status, 400);
  assert.equal((await triage(mod, id, { triage: 'confirmed', device: 'watch' })).status, 400);
  assert.equal((await triage(mod, id, { triage: 'confirmed' })).status, 200);
  assert.equal((await live(ben, 'bug_major'))[0].points, 10, 'Annoying is major');
  const out = await triage(mod, id, { triage: 'confirmed', level: 'critical', helpful: true });
  assert.equal(out.body.confirmed_level, 'critical');
  assert.equal((await live(ben, 'bug_major')).length, 0);
  assert.equal((await live(ben, 'bug_critical'))[0].points, 20);
  assert.equal((await live(ben, 'helpful'))[0].points, 3);
  assert.equal(await beta(ben), 23);
  await triage(mod, id, { triage: 'not_a_bug' });
  assert.equal(await beta(ben), 0, 'not a bug takes everything back');
  assert.ok((await auditCount('bug_triage_confirmed')) >= 2);
});

test('on: a duplicate earns its reporter 1', async () => {
  const original = await fileBug(ann);
  const copy = await fileBug(cal);
  await triage(mod, original, { triage: 'confirmed' });
  await triage(mod, copy, { triage: 'duplicate', duplicate_of: original });
  assert.equal((await live(cal, 'bug_duplicate'))[0].points, 1);
});

test('on: community activity and upvotes are kept apart and never count toward Pilot points', async () => {
  const before = await beta(cal);
  const at = new Date().toISOString();
  // A real post: the scorecard counts it as participation (2 community points).
  await w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', 'Hello', ?3)").bind(crypto.randomUUID(), cal.id, at).run();
  await w.db.batch([
    w.db.prepare("insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on) values (?1, ?2, 'idea', ?3, 'upvote', 1, ?4, ?5)")
      .bind(crypto.randomUUID(), cal.id, crypto.randomUUID(), at, at.slice(0, 10)),
  ]);
  const me = (await get(cal, '/builder/me')).body;
  assert.equal(me.points, before);
  assert.equal(me.community_points, 3);
  assert.equal(me.rules, '2027');
});

test('on: ideas earn 5 when accepted and 5 more when shipped; Not planned takes them back', async () => {
  const idea = (await post(ann, '/suggestions', { area: 'feed', title: 'Pin posts', body: 'Let me pin a post.' })).body.id;
  const set = (status) => post(mod, `/suggestions/${idea}/status`, { status });
  assert.equal((await set('planned')).status, 200);
  assert.equal((await live(ann, 'idea_accepted'))[0].points, 5);
  await set('done');
  assert.equal((await live(ann, 'idea_shipped'))[0].points, 5);
  await set('not_planned');
  assert.equal((await live(ann, 'idea_accepted')).length + (await live(ann, 'idea_shipped')).length, 0);
});

test('on: testing on this phase’s device earns double; another device doesn’t', async () => {
  await setPhases([['desktop', day(-15), day(5)], ['mobile', day(6), day(30)], ['tablet', day(31), day(40)], ['release_candidate', day(41), day(50)]]);
  const onDesktop = await fileBug(ben, { device: 'Windows laptop' });
  await triage(mod, onDesktop, { triage: 'confirmed' });
  const row = (await live(ben, 'bug_minor')).find((r) => r.source_id === onDesktop);
  assert.deepEqual([row.base_points, row.points, row.boost, row.device, row.phase_id], [5, 10, 'phase_focus', 'desktop', 'desktop']);
  const onPhone = await fileBug(ben, { device: 'iPhone' });
  await triage(mod, onPhone, { triage: 'confirmed' });
  const phone = (await live(ben, 'bug_minor')).find((r) => r.source_id === onPhone);
  assert.deepEqual([phone.points, phone.boost], [5, null]);
  // The team's device wins over what the member typed.
  const told = await fileBug(cal, { device: 'iPhone' });
  await triage(mod, told, { triage: 'confirmed', device: 'desktop' });
  assert.equal((await live(cal, 'bug_minor')).find((r) => r.source_id === told).points, 10);
});

test('on: testing every week of the phase earns ×1.5', async () => {
  const at = new Date().toISOString();
  await w.db.batch([day(-14), day(-7)].map((d) => w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on)
    values (?1, ?2, 'to_test', ?3, 'to_test_done', 2, ?4, ?5)`).bind(crypto.randomUUID(), ann.id, crypto.randomUUID(), at, d)));
  const id = await fileBug(ann, { device: 'iPhone' });
  await triage(mod, id, { triage: 'confirmed' });
  const row = (await live(ann, 'bug_minor')).find((r) => r.source_id === id);
  assert.deepEqual([row.points, row.boost, row.boost_factor], [8, 'streak', 1.5]);
  assert.equal((await get(ann, '/builder/me')).body.boost_now.streak, true);
});

test('Super Admin: bug bashes are announced, checked, and double testing points while they run', async () => {
  const soon = new Date(Date.now() - 3600e3).toISOString();
  const later = new Date(Date.now() + 47 * 3600e3).toISOString();
  assert.equal((await post(mod, '/admin/beta/bug-bashes', { starts_at: soon, ends_at: later })).status, 403);
  assert.equal((await post(boss, '/admin/beta/bug-bashes', { starts_at: soon, ends_at: new Date(Date.now() + 120 * 3600e3).toISOString() })).status, 400, 'over four days');
  assert.equal((await post(boss, '/admin/beta/bug-bashes', { starts_at: later, ends_at: soon })).status, 400);
  const made = await post(boss, '/admin/beta/bug-bashes', { starts_at: soon, ends_at: later, label: 'Weekend bash' });
  assert.equal(made.status, 200);
  assert.equal(await auditCount('beta_bug_bash_add'), 1);
  const id = await fileBug(cal, { device: 'iPhone' });
  await triage(mod, id, { triage: 'confirmed' });
  const row = (await live(cal, 'bug_minor')).find((r) => r.source_id === id);
  assert.deepEqual([row.points, row.boost], [10, 'bug_bash']);
  assert.equal((await post(boss, `/admin/beta/bug-bashes/${made.body.id}/cancel`)).status, 200);
  assert.equal((await post(boss, `/admin/beta/bug-bashes/${made.body.id}/cancel`)).status, 400);
  assert.equal(await auditCount('beta_bug_bash_cancel'), 1);
  assert.equal((await live(cal, 'bug_minor')).find((r) => r.source_id === id).points, 10, 'points earned in it stay');
  const view = (await get(boss, '/admin/beta')).body;
  assert.equal(view.current_phase, 'desktop');
  assert.equal(view.bug_bashes.length, 1);
});

test('Super Admin: phases move in order, never overlapping, audited', async () => {
  await setPhases(FUTURE);
  assert.equal((await put(mod, '/admin/beta/phases/desktop', { starts_on: '2099-01-02', ends_on: '2099-01-30' })).status, 403);
  assert.equal((await put(boss, '/admin/beta/phases/nope', { starts_on: '2099-01-02', ends_on: '2099-01-30' })).status, 404);
  assert.equal((await put(boss, '/admin/beta/phases/desktop', { starts_on: '2099-02-30', ends_on: '2099-01-30' })).status, 400, 'not a date');
  assert.equal((await put(boss, '/admin/beta/phases/desktop', { starts_on: '2099-01-20', ends_on: '2099-01-10' })).status, 400);
  assert.equal((await put(boss, '/admin/beta/phases/desktop', { starts_on: '2099-01-01', ends_on: '2099-02-05' })).status, 400, 'runs into Mobile');
  assert.equal((await put(boss, '/admin/beta/phases/mobile', { starts_on: '2099-01-20', ends_on: '2099-03-14' })).status, 400, 'starts inside Desktop');
  const moved = await put(boss, '/admin/beta/phases/desktop', { starts_on: '2099-01-04', ends_on: '2099-01-28' });
  assert.equal(moved.status, 200);
  assert.equal(await auditCount('beta_phase_move'), 1);
  assert.equal((await w.db.prepare("select starts_on from beta_phases where id = 'desktop'").first()).starts_on, '2099-01-04');
});

test('on: the earlier levels and free months are not given (they come with the rewards engine)', async () => {
  const id = await fileBug(ben, { device: 'Windows laptop' });
  await triage(mod, id, { triage: 'confirmed', level: 'critical' });
  await triage(mod, await fileBug(ben), { triage: 'confirmed', level: 'critical' });
  assert.ok((await beta(ben)) >= 25);
  assert.equal((await w.db.prepare('select count(*) as n from builder_rewards where profile_id = ?1').bind(ben.id).first()).n, 0);
});

test('on: Top Builders and the Super Admin board count Pilot points only', async () => {
  const top = (await get(ben, '/builder/top')).body.find((r) => r.profile_id === cal.id);
  assert.equal(top.points, await beta(cal));
  const board = (await get(boss, '/admin/builder')).body.board.find((r) => r.profile_id === cal.id);
  assert.equal(board.points, await beta(cal));
});
