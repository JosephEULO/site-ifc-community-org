// Collective+ rewards for testing: the rewards engine (migrations/0090_beta_rewards.sql, src/modules/betaRewards.js;
// owner, Dec 2026, docs/beta/BETA-PROGRAM.md build step 2). Switch beta_rewards needs beta_points (and the scorecard) on
// and starts off. On: Beta points reach steps, each a pending free month of the member's Collective+ option; approval
// starts it at once and never shortens a longer grant; the Super Admin can reverse it with a reason; the caps hold.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { BASE_STEPS, PATH_TIERS, REWARD_CAPS, addMonths, levelOfStep, stepsFor, stepsOf } from '../src/modules/betaRewards.js';

// The rules, on their own ------------------------------------------------------------------------------------------

test('the caps, base steps and Collective+ options are the owner’s', () => {
  assert.deepEqual({ ...REWARD_CAPS }, { founding: 18, pilot: 12 });
  assert.deepEqual({ ...BASE_STEPS }, { founding: 12, pilot: 6 });
  assert.deepEqual(PATH_TIERS.emerging, ['storyteller']);
  assert.deepEqual(PATH_TIERS.creator, ['filmmaker']);
  assert.deepEqual(PATH_TIERS.talent_creator, ['talent', 'filmmaker']);
});

test('months are calendar months; the 31st lands on the last day of a short month', () => {
  assert.equal(addMonths('2027-01-15T10:00:00.000Z', 1), '2027-02-15T10:00:00.000Z');
  assert.equal(addMonths('2027-01-31T10:00:00.000Z', 1), '2027-02-28T10:00:00.000Z');
  assert.equal(addMonths('2027-11-30T00:00:00.000Z', 3), '2028-02-29T00:00:00.000Z');
});

test('steps reached and the next one; bonus steps are recorded as bonus_1..4', () => {
  const steps = [{ step: 1, kind: 'step', points: 25 }, { step: 2, kind: 'step', points: 60 }, { step: 7, kind: 'bonus', points: 360 }];
  assert.deepEqual(stepsFor(steps, 0).reached, []);
  assert.equal(stepsFor(steps, 60).reached.length, 2);
  assert.equal(stepsFor(steps, 60).next.points, 360);
  assert.equal(stepsFor(steps, 999).next, null);
  assert.equal(levelOfStep('pilot', steps[2]), 'bonus_1');
  assert.equal(levelOfStep('founding', { step: 13, kind: 'bonus' }), 'bonus_1');
  assert.equal(levelOfStep('founding', { step: 4, kind: 'step' }), 'step_4');
});

// In the Worker ----------------------------------------------------------------------------------------------------

let w;
let n = 0;
// Joined before 2027 is a Founding Member, whatever day the tests run on; after it, a Pilot Member (foundingMember.js).
const BEFORE_CUTOFF = '2026-06-15T12:00:00.000Z';
const AFTER_CUTOFF = '2027-02-01T12:00:00.000Z';
async function person(role = 'member', createdAt = BEFORE_CUTOFF) {
  const id = crypto.randomUUID();
  const token = 'tok-br' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `br${n}@example.test`, `Sample Tester ${n}`, `brtester${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  await w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(id, createdAt).run();
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const give = (who, points) => post(boss, '/admin/builder/adjust', { profile_id: who.id, points, reason: 'Test points' });
const rewards = async (who) => (await w.db.prepare("select * from builder_rewards where profile_id = ?1 and kind = 'free_time' order by created_at, level").bind(who.id).all()).results;
const pendingOf = async (who) => (await rewards(who)).filter((r) => r.status === 'pending');
const approve = (id) => post(boss, `/admin/builder/rewards/${id}`, { decision: 'approve' });
const extras = async (who) => (await w.db.prepare('select * from collective_plus_extras where profile_id = ?1 order by starts_at').bind(who.id).all()).results;
const grantRows = async (who) => (await w.db.prepare('select * from tier_grants where profile_id = ?1').bind(who.id).all()).results;
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const told = async (who, detail) => (await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'builder_reward' and detail = ?2").bind(who.id, detail).first()).n;
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

let boss; let mod;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  for (const id of ['report_bug', 'beta_builder_scorecard', 'beta_points']) await switchTo(id, true);
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off; both tracks’ steps come from betaRules.js (one source with Pilot HQ)', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'beta_rewards'").first()).enabled, 0);
  assert.equal(await w.db.prepare("select name from sqlite_master where name = 'beta_reward_steps'").first(), null);
  const founding = stepsOf('founding');
  const pilot = stepsOf('pilot');
  assert.deepEqual(founding.filter((r) => r.kind === 'step').map((r) => r.points), [25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700]);
  assert.deepEqual(founding.filter((r) => r.kind === 'bonus').map((r) => r.points), [800, 900, 1000, 1100]);
  assert.deepEqual(pilot.filter((r) => r.kind === 'step').map((r) => r.points), [25, 60, 100, 150, 200, 260]);
  assert.deepEqual(pilot.filter((r) => r.kind === 'bonus').map((r) => r.points), [360, 460, 560, 660]);
  assert.ok([...founding, ...pilot].every((r) => r.months === 1));
});

test('off: no steps are given, /builder/me has no steps, the admin view has no approved list, and Reverse is refused', async () => {
  const ann = await person();
  await put(ann, '/builder/me/prefs', { reward_path: 'talent' });
  assert.equal((await give(ann, 300)).status, 200);
  assert.equal((await rewards(ann)).length, 0);
  const me = (await get(ann, '/builder/me')).body;
  assert.equal(me.steps, null);
  const board = (await get(boss, '/admin/builder')).body;
  assert.equal(board.rewards_on, false);
  assert.deepEqual(board.approved, []);
  assert.equal((await post(boss, `/admin/builder/rewards/${crypto.randomUUID()}/reverse`, { reason: 'x' })).status, 404);
});

test('on but Beta points off: no steps (the earlier 2026 rules apply as before)', async () => {
  await switchTo('beta_rewards', true);
  await switchTo('beta_points', false);
  try {
    const bea = await person();
    await put(bea, '/builder/me/prefs', { reward_path: 'talent' });
    await give(bea, 100);
    assert.equal((await rewards(bea)).filter((r) => r.level.startsWith('step_') || r.level.startsWith('bonus_')).length, 0);
    assert.equal((await get(bea, '/builder/me')).body.steps, null);
  } finally {
    await switchTo('beta_points', true);
  }
});

test('on: steps reached become pending months, once each; /builder/me shows the step and the next one', async () => {
  const cara = await person();
  await put(cara, '/builder/me/prefs', { reward_path: 'talent' });
  await give(cara, 100);
  const got = await pendingOf(cara);
  assert.deepEqual(got.map((r) => r.level).sort(), ['step_1', 'step_2', 'step_3']);
  assert.ok(got.every((r) => r.months === 1 && r.path === 'talent' && r.track === 'founding'));
  await give(cara, 10); // no new step
  assert.equal((await rewards(cara)).length, 3);
  const me = (await get(cara, '/builder/me')).body;
  assert.equal(me.steps.track, 'founding');
  assert.equal(me.steps.step, 3);
  assert.equal(me.steps.next_step, 4);
  assert.equal(me.steps.next_points, 150);
  assert.equal(me.steps.to_next, 40);
  assert.equal(me.steps.months, 3);
  assert.equal(me.steps.cap, 18);
  assert.equal(me.max_free_months, 18);
  assert.equal(await told(cara, 'step'), 1, 'told once for the three new steps; no new step, no notice');
});

test('Beta Testers (joined in 2027) have 6 steps, then bonus steps every 100 points, and a cap of 12', async () => {
  const dev = await person('member', AFTER_CUTOFF);
  await put(dev, '/builder/me/prefs', { reward_path: 'creator' });
  await give(dev, 460);
  await give(dev, 300); // 760
  const levels = (await rewards(dev)).map((r) => r.level).sort();
  assert.deepEqual(levels, ['bonus_1', 'bonus_2', 'bonus_3', 'bonus_4', 'step_1', 'step_2', 'step_3', 'step_4', 'step_5', 'step_6']);
  assert.ok((await rewards(dev)).every((r) => r.track === 'pilot'));
  const me = (await get(dev, '/builder/me')).body.steps;
  assert.deepEqual([me.track, me.cap, me.base_steps, me.step, me.step_kind, me.next_step], ['pilot', 12, 6, 10, 'bonus', null]);
});

test('the cap holds: earlier free months count, and a step is cut short or not given past it', async () => {
  const eve = await person('member', AFTER_CUTOFF);
  await put(eve, '/builder/me/prefs', { reward_path: 'talent' });
  // 10 months already earned under the earlier rules.
  await w.db.prepare("insert into builder_rewards (id, profile_id, level, kind, path, months, status, created_at) values (?1, ?2, 'beta_builder', 'free_time', 'talent', 10, 'approved', ?3)")
    .bind(crypto.randomUUID(), eve.id, new Date().toISOString()).run();
  await give(eve, 200);
  const steps = (await rewards(eve)).filter((r) => r.level.startsWith('step_'));
  assert.equal(steps.length, 2, 'only two more months fit under 12');
  assert.equal((await get(eve, '/builder/me')).body.free_months, 12);
  // Founding: 12 base + 4 bonus + every phase is 17, under 18; with 2 months already it stops at 18.
  const fay = await person();
  await put(fay, '/builder/me/prefs', { reward_path: 'talent' });
  await w.db.prepare("insert into builder_rewards (id, profile_id, level, kind, path, months, status, created_at) values (?1, ?2, 'beta_tester', 'free_time', 'talent', 2, 'approved', ?3)")
    .bind(crypto.randomUUID(), fay.id, new Date().toISOString()).run();
  const at = new Date().toISOString();
  await w.db.batch(['desktop', 'mobile', 'tablet', 'release_candidate'].map((ph) => w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on, phase_id)
    values (?1, ?2, 'bug', ?3, 'bug_minor', 0, ?4, ?5, ?6)`).bind(crypto.randomUUID(), fay.id, crypto.randomUUID(), at, at.slice(0, 10), ph)));
  await give(fay, 500);
  await give(fay, 500);
  await give(fay, 200); // 1200: every step and bonus reached
  const total = (await w.db.prepare("select sum(months) as n from builder_rewards where profile_id = ?1 and kind = 'free_time' and status in ('pending', 'approved')").bind(fay.id).first()).n;
  assert.equal(total, 18);
  assert.equal((await get(fay, '/builder/me')).body.steps.every_phase, true);
});

test('testing in every phase is worth one more month', async () => {
  const gil = await person();
  await put(gil, '/builder/me/prefs', { reward_path: 'emerging' });
  const at = new Date().toISOString();
  await w.db.batch(['desktop', 'mobile', 'tablet'].map((ph) => w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on, phase_id)
    values (?1, ?2, 'to_test', ?3, 'to_test_done', 2, ?4, ?5, ?6)`).bind(crypto.randomUUID(), gil.id, crypto.randomUUID(), at, at.slice(0, 10), ph)));
  await give(gil, 1);
  assert.equal((await rewards(gil)).some((r) => r.level === 'every_phase'), false, 'three phases are not enough');
  await w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on, phase_id)
    values (?1, ?2, 'bug', ?3, 'bug_minor', 5, ?4, ?5, 'release_candidate')`).bind(crypto.randomUUID(), gil.id, crypto.randomUUID(), at, at.slice(0, 10)).run();
  await give(gil, 1);
  assert.equal((await rewards(gil)).filter((r) => r.level === 'every_phase').length, 1);
});

test('declining writes nothing and frees the month under the cap', async () => {
  const hal = await person();
  await put(hal, '/builder/me/prefs', { reward_path: 'talent_creator' });
  await give(hal, 25);
  const [r] = await pendingOf(hal);
  assert.equal((await post(boss, `/admin/builder/rewards/${r.id}`, { decision: 'decline', note: 'Not this time' })).status, 200);
  assert.equal((await extras(hal)).length, 0);
  assert.equal((await grantRows(hal)).length, 0);
  assert.equal((await w.db.prepare('select count(*) as n from beta_reward_grants where profile_id = ?1').bind(hal.id).first()).n, 0);
  assert.equal((await get(hal, '/builder/me')).body.steps.months, 0);
  assert.equal(await told(hal, 'declined'), 1);
});

test('approving Talent starts an extra now; the next month starts where it ends; audited and told', async () => {
  const ivy = await person();
  await put(ivy, '/builder/me/prefs', { reward_path: 'talent' });
  await give(ivy, 60);
  const [a, b] = await pendingOf(ivy);
  assert.equal((await post(mod, `/admin/builder/rewards/${a.id}`, { decision: 'approve' })).status, 403);
  const out = await approve(a.id);
  assert.equal(out.status, 200);
  assert.equal(out.body.started[0].kind, 'extra');
  await approve(b.id);
  const [x, y] = await extras(ivy);
  assert.deepEqual([x.tier, x.source, y.tier, y.source], ['talent', 'reward', 'talent', 'reward']);
  assert.equal(y.starts_at, x.ends_at, 'the second month follows the first');
  assert.ok(Math.abs(Date.parse(x.starts_at) - Date.now()) < 60e3, 'starts right away');
  assert.ok(days(x.starts_at, x.ends_at) >= 28 && days(x.starts_at, x.ends_at) <= 31);
  assert.ok((await auditCount('builder_reward_approve')) >= 2);
  const row = await w.db.prepare("select after from audit_log where action = 'builder_reward_approve' and target_id = ?1 limit 1").bind(ivy.id).first();
  assert.equal(JSON.parse(row.after).started[0].kind, 'extra', 'the audit says what was started');
  assert.equal(await told(ivy, 'started'), 2);
  const board = (await get(boss, '/admin/builder')).body;
  assert.equal(board.rewards_on, true);
  assert.ok(board.approved.some((r) => r.id === a.id && r.grants[0].kind === 'extra'));
});

test('Talent & Creator writes both extras', async () => {
  const jo = await person();
  await put(jo, '/builder/me/prefs', { reward_path: 'talent_creator' });
  await give(jo, 25);
  await approve((await pendingOf(jo))[0].id);
  assert.deepEqual((await extras(jo)).map((e) => e.tier).sort(), ['filmmaker', 'talent']);
});

test('a step reached before the member chose an option takes the option chosen since', async () => {
  const kit = await person();
  await give(kit, 25);
  const [r] = await pendingOf(kit);
  assert.equal(r.path, null);
  assert.equal((await approve(r.id)).status, 400, 'nothing chosen yet');
  await put(kit, '/builder/me/prefs', { reward_path: 'creator' });
  assert.equal((await approve(r.id)).status, 200);
  assert.equal((await extras(kit))[0].tier, 'filmmaker');
});

test('Emerging: one tier_grants row per member, written then extended', async () => {
  const lia = await person();
  await put(lia, '/builder/me/prefs', { reward_path: 'emerging' });
  await give(lia, 60);
  const [a, b] = await pendingOf(lia);
  await approve(a.id);
  let rows = await grantRows(lia);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tier, 'storyteller');
  const firstEnd = rows[0].ends_at;
  await approve(b.id);
  rows = await grantRows(lia);
  assert.equal(rows.length, 1, 'still one row');
  assert.equal(rows[0].ends_at, addMonths(firstEnd, 1));
});

test('overlap with a longer Founding grant: extended from its end, never shortened or lowered', async () => {
  const max = await person();
  await put(max, '/builder/me/prefs', { reward_path: 'emerging' });
  const far = '2028-06-01T00:00:00.000Z';
  await w.db.prepare("insert into tier_grants (profile_id, tier, ends_at, note, granted_by, granted_at) values (?1, 'filmmaker', ?2, 'Founding grant', ?3, ?4)")
    .bind(max.id, far, boss.id, new Date().toISOString()).run();
  await give(max, 25);
  await approve((await pendingOf(max))[0].id);
  const [g] = await grantRows(max);
  assert.equal(g.tier, 'filmmaker', 'the higher level is kept');
  assert.equal(g.ends_at, addMonths(far, 1), 'one month after the Founding grant ends');
  // A grant with no end already covers it: nothing changes.
  const ned = await person();
  await put(ned, '/builder/me/prefs', { reward_path: 'emerging' });
  await w.db.prepare("insert into tier_grants (profile_id, tier, ends_at, note, granted_at) values (?1, 'talent', null, 'Founding grant', ?2)").bind(ned.id, new Date().toISOString()).run();
  await give(ned, 25);
  const out = await approve((await pendingOf(ned))[0].id);
  assert.equal(out.body.started[0].kind, 'covered');
  assert.equal((await grantRows(ned))[0].ends_at, null);
  // Extras: a longer staff extra is followed, an endless one covers it.
  const ola = await person();
  await put(ola, '/builder/me/prefs', { reward_path: 'talent' });
  await w.db.prepare("insert into collective_plus_extras (id, profile_id, tier, starts_at, ends_at, source, granted_at) values (?1, ?2, 'talent', ?3, ?4, 'staff', ?3)")
    .bind(crypto.randomUUID(), ola.id, new Date().toISOString(), far).run();
  await give(ola, 25);
  await approve((await pendingOf(ola))[0].id);
  const reward = (await extras(ola)).find((e) => e.source === 'reward');
  assert.equal(reward.starts_at, far);
  assert.equal(reward.ends_at, addMonths(far, 1));
});

test('reversing: needs a reason and an approved reward; undoes exactly what was written; audited; not given again', async () => {
  const pia = await person();
  await put(pia, '/builder/me/prefs', { reward_path: 'talent' });
  await give(pia, 60);
  const [a, b] = await pendingOf(pia);
  assert.equal((await post(boss, `/admin/builder/rewards/${a.id}/reverse`, { reason: 'Mistake' })).status, 400, 'still pending');
  await approve(a.id);
  await approve(b.id);
  const [x, y] = await extras(pia);
  assert.equal((await post(mod, `/admin/builder/rewards/${a.id}/reverse`, { reason: 'Mistake' })).status, 403);
  assert.equal((await post(boss, `/admin/builder/rewards/${a.id}/reverse`, { reason: '  ' })).status, 400);
  const out = await post(boss, `/admin/builder/rewards/${a.id}/reverse`, { reason: 'Points were a mistake' });
  assert.equal(out.status, 200);
  const after = await extras(pia);
  assert.ok(after.find((e) => e.id === x.id).revoked_at, 'the first extra is taken away');
  const moved = after.find((e) => e.id === y.id);
  assert.ok(Date.parse(moved.starts_at) < Date.parse(y.starts_at), 'the later month moves up');
  assert.ok(Date.parse(moved.starts_at) >= Date.now() - 60e3, 'never into the past');
  assert.equal((await post(boss, `/admin/builder/rewards/${a.id}/reverse`, { reason: 'Again' })).status, 400, 'already reversed');
  assert.equal(await auditCount('builder_reward_reverse'), 1);
  assert.equal(JSON.parse((await w.db.prepare("select after from audit_log where action = 'builder_reward_reverse'").first()).after).reason, 'Points were a mistake');
  assert.equal(await told(pia, 'reversed'), 1);
  assert.equal((await get(pia, '/builder/me')).body.steps.months, 1);
  await give(pia, 5);
  assert.equal((await rewards(pia)).filter((r) => r.level === a.level).length, 1, 'a reversed step is not given again');
});

test('two Reverse requests at the same moment: only one undoes the reward', async () => {
  const una = await person();
  await put(una, '/builder/me/prefs', { reward_path: 'talent' });
  await give(una, 100);
  const pending = await pendingOf(una);
  assert.ok(pending.length >= 3, `${pending.length} steps`);
  for (const p of pending.slice(0, 3)) await approve(p.id);
  const [x, y, z] = await extras(una);
  const span = Date.parse(x.ends_at) - Date.parse(x.starts_at);
  const before = await auditCount('builder_reward_reverse');
  const outs = await Promise.all([1, 2, 3].map(() => post(boss, `/admin/builder/rewards/${pending[0].id}/reverse`, { reason: 'Race' })));
  assert.deepEqual(outs.map((o) => o.status).sort(), [200, 400, 400], 'one wins, the others are refused');
  const after = await extras(una);
  assert.ok(after.find((e) => e.id === x.id).revoked_at, 'the first extra is taken away');
  for (const e of [y, z]) {
    const moved = after.find((a) => a.id === e.id);
    assert.ok(Date.parse(moved.starts_at) < Date.parse(e.starts_at), 'moved up');
    assert.ok(Date.parse(e.starts_at) - Date.parse(moved.starts_at) <= span, 'moved up once (at most one month), not twice');
    assert.ok(Date.parse(moved.starts_at) >= Date.now() - 60e3, 'never into the past');
  }
  assert.equal(await auditCount('builder_reward_reverse'), before + 1, 'audited once');
  assert.equal(await told(una, 'reversed'), 1, 'told once');
  assert.equal((await w.db.prepare('select count(*) as n from beta_reward_grants where reward_id = ?1 and reversed_at is not null').bind(pending[0].id).first()).n, 1);
});

test('reversing Emerging: a grant we made goes back; an extension comes off the end', async () => {
  const quin = await person();
  await put(quin, '/builder/me/prefs', { reward_path: 'emerging' });
  await give(quin, 25);
  const [r] = await pendingOf(quin);
  await approve(r.id);
  assert.equal((await grantRows(quin)).length, 1);
  await post(boss, `/admin/builder/rewards/${r.id}/reverse`, { reason: 'Test' });
  assert.equal((await grantRows(quin)).length, 0, 'the grant this reward made is gone');
  const rae = await person();
  await put(rae, '/builder/me/prefs', { reward_path: 'emerging' });
  const far = '2028-03-15T00:00:00.000Z';
  await w.db.prepare("insert into tier_grants (profile_id, tier, ends_at, note, granted_at) values (?1, 'storyteller', ?2, 'Founding grant', ?3)").bind(rae.id, far, new Date().toISOString()).run();
  await give(rae, 25);
  const [s] = await pendingOf(rae);
  await approve(s.id);
  assert.equal((await grantRows(rae))[0].ends_at, addMonths(far, 1));
  await post(boss, `/admin/builder/rewards/${s.id}/reverse`, { reason: 'Test' });
  const [g] = await grantRows(rae);
  assert.equal(g.ends_at, far, 'back to the Founding grant’s own end');
  assert.equal(g.note, 'Founding grant');
});

test('before the migration (no tables, no switch row): nothing breaks and nothing new is read', async () => {
  await w.db.batch([
    w.db.prepare('drop table if exists beta_reward_grants'),
    w.db.prepare("delete from community_modules where id = 'beta_rewards'"),
  ]);
  const sam = await person();
  await put(sam, '/builder/me/prefs', { reward_path: 'talent' });
  assert.equal((await give(sam, 100)).status, 200);
  const me = await get(sam, '/builder/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.steps, null);
  const board = await get(boss, '/admin/builder');
  assert.equal(board.status, 200);
  assert.equal(board.body.rewards_on, false);
  assert.equal((await post(boss, `/admin/builder/rewards/${crypto.randomUUID()}/reverse`, { reason: 'x' })).status, 404);
});

test('no beta_rewards row: every beta_rewards route is 404 module_off for the Super Admin, nothing answers 500', async () => {
  const { betaRewardsRoutes } = await import('../src/modules/betaRewards.js');
  const { SEEDED_OFF } = await import('../src/moduleGate.js');
  assert.ok(SEEDED_OFF.has('beta_rewards'));
  assert.equal(await w.db.prepare("select 1 from community_modules where id = 'beta_rewards'").first(), null);
  assert.ok(betaRewardsRoutes.length >= 1);
  for (const r of betaRewardsRoutes) {
    const path = r.path.replace(/:[a-z_]+/g, crypto.randomUUID());
    const res = await w.call(path, { method: r.method, token: boss.token, ...(r.method === 'GET' ? {} : { body: { reason: 'Test' } }) });
    assert.equal(res.status, 404, `${r.method} ${r.path}`);
    assert.equal(res.body.error, 'module_off', `${r.method} ${r.path}`);
  }
  // The scorecard's own routes that read the rewards engine still answer, never 500.
  for (const [method, path] of [['GET', '/builder/me'], ['GET', '/admin/builder']]) assert.equal((await w.call(path, { method, token: boss.token })).status, 200, path);
  assert.notEqual((await post(boss, `/admin/builder/rewards/${crypto.randomUUID()}`, { decision: 'approve' })).status, 500);
});
