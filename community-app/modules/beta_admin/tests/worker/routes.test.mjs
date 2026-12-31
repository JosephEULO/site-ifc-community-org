// The Pilot desk (beta_admin) in the real Worker (Miniflare) with every migration applied: off until it, its parent
// (Pilot Builder points) and Pilot points are on; Super Admin only; naming a Tester of the Phase (one per phase, one month
// per member, inside the cap, pending until approved); taking a name back; giving the month later; audit lines.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { PHASE_IDS, cleanNote } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member', extra = {}) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)")
    .bind(id, `pd${n}@example.test`, `Sample Tester ${n}`, `pdtester${n}`, role, extra.ai ? 1 : 0).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
/** A confirmed testing entry in a phase, as the ledger writes them. */
const points = (who, phase, pts) => w.db.prepare(`insert into builder_points (id, profile_id, reason, points, source_kind, source_id, phase_id, created_at, earned_on)
  values (?1, ?2, 'bug_major', ?3, 'bug', ?4, ?5, ?6, ?7)`).bind(crypto.randomUUID(), who.id, pts, crypto.randomUUID(), phase, new Date().toISOString(), new Date().toISOString().slice(0, 10)).run();
const monthOf = async (who) => w.db.prepare("select * from builder_rewards where profile_id = ?1 and kind = 'free_time' and level = 'tester_of_phase'").bind(who.id).first();
const audits = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const name = (who, phase, profileId, note) => post(who, '/m/beta-admin/testers', { phase_id: phase, profile_id: profileId, ...(note === undefined ? {} : { note }) });

let boss; let ann; let ben; let cat; let mod;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin');
  mod = await person('moderator');
  ann = await person();
  ben = await person();
  cat = await person();
});
after(() => w?.mf.dispose());

test('the rules on their own: the four phases, notes on one line', () => {
  assert.deepEqual([...PHASE_IDS], ['desktop', 'mobile', 'tablet', 'release_candidate']);
  assert.equal(cleanNote('  Found   12\nbugs  '), 'Found 12 bugs');
  assert.equal(cleanNote('x'.repeat(400)).length, 300);
  assert.equal(cleanNote(7), '');
});

test('off until it, Pilot Builder points and Pilot points are all on; then for the Super Admin only', async () => {
  assert.equal((await get(boss, '/m/beta-admin/desk')).status, 404, 'no switch row: off');
  await switchTo('beta_admin', true);
  assert.equal((await get(boss, '/m/beta-admin/desk')).status, 404, 'its parent is off');
  await switchTo('beta_builder_scorecard', true);
  assert.equal((await get(boss, '/m/beta-admin/desk')).status, 404, 'Pilot points are off');
  await switchTo('beta_points', true);
  assert.equal((await get(boss, '/m/beta-admin/desk')).status, 200);
  assert.equal((await get(mod, '/m/beta-admin/desk')).status, 403, 'a moderator can’t open it');
  assert.equal((await get(ann, '/m/beta-admin/desk')).status, 403);
  assert.equal((await w.call('/m/beta-admin/desk')).status, 401);
  assert.equal((await name(ann, 'desktop', ann.id)).status, 403, 'a member can’t name themselves');
});

test('the desk: phases in order, the members with the most points in each, nothing pending while rewards are off', async () => {
  await points(ann, 'desktop', 30);
  await points(ben, 'desktop', 50);
  await points(ben, 'mobile', 5);
  const d = (await get(boss, '/m/beta-admin/desk')).body;
  assert.equal(d.rewards_on, false);
  assert.deepEqual(d.phases.map((p) => p.id), ['desktop', 'mobile', 'tablet', 'release_candidate']);
  assert.deepEqual(d.phases[0].candidates.map((c) => [c.profile_id, c.points]), [[ben.id, 50], [ann.id, 30]]);
  assert.deepEqual(d.phases[1].candidates.map((c) => c.profile_id), [ben.id]);
  assert.equal(d.phases[0].tester, null);
  assert.deepEqual(d.pending, []);
});

test('naming while rewards are off: the name is kept, no month yet; the month can be given once rewards are on', async () => {
  const r = await name(boss, 'desktop', ben.id, 'Found the sign-in loop');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.month, { given: 0, waiting: 'rewards_off' });
  assert.equal(await monthOf(ben), null);
  assert.equal(await audits('beta_tester_of_phase_name'), 1);
  assert.equal((await post(boss, '/m/beta-admin/testers/desktop/month')).status, 400, 'rewards still off');
  await switchTo('beta_rewards', true);
  const d = (await get(boss, '/m/beta-admin/desk')).body;
  assert.equal(d.phases[0].tester.profile_id, ben.id);
  assert.equal(d.phases[0].tester.note, 'Found the sign-in loop');
  assert.equal(d.phases[0].tester.month, null, 'named, month not given yet');
  const give = await post(boss, '/m/beta-admin/testers/desktop/month');
  assert.equal(give.status, 200);
  assert.equal(give.body.month.given, 1);
  const m = await monthOf(ben);
  assert.equal(m.status, 'pending', 'waits for the Super Admin like every month');
  assert.equal(m.months, 1);
  const again = await post(boss, '/m/beta-admin/testers/desktop/month');
  assert.equal(again.body.month.had, true, 'given once');
  assert.ok((await get(boss, '/m/beta-admin/desk')).body.pending.some((p) => p.id === m.id && p.level === 'tester_of_phase'));
});

test('one name per phase; one month per member however many phases name them; approving it starts a free month', async () => {
  const taken = await name(boss, 'desktop', ann.id);
  assert.equal(taken.status, 409, 'take the name back first');
  assert.equal((await name(boss, 'mobile', ben.id)).status, 200);
  const rows = (await w.db.prepare("select count(*) as n from builder_rewards where profile_id = ?1 and level = 'tester_of_phase'").bind(ben.id).first()).n;
  assert.equal(rows, 1, 'still one month');
  const m = await monthOf(ben);
  await w.call('/builder/me/prefs', { method: 'PUT', token: ben.token, body: { reward_path: 'creator' } });
  const ok = await post(boss, `/admin/builder/rewards/${m.id}`, { decision: 'approve' });
  assert.equal(ok.status, 200);
  assert.equal((await monthOf(ben)).status, 'approved');
  assert.equal((await get(boss, '/m/beta-admin/desk')).body.phases[0].tester.month, 'approved');
});

test('taking a name back: a waiting month is declined unless another phase names them; an approved one stays', async () => {
  // ben is named for desktop and mobile, his month approved: clearing one keeps it, clearing both keeps the approved month.
  assert.equal((await post(boss, '/m/beta-admin/testers/mobile/clear')).body.month, 'kept');
  assert.equal((await post(boss, '/m/beta-admin/testers/desktop/clear')).body.month, 'approved');
  assert.equal((await monthOf(ben)).status, 'approved', 'reverse it in Admin, Pilot Builders');
  assert.equal((await post(boss, '/m/beta-admin/testers/desktop/clear')).status, 404, 'nobody is named now');
  // ann: named, pending, taken back: declined.
  assert.equal((await name(boss, 'desktop', ann.id)).body.month.given, 1);
  assert.equal((await monthOf(ann)).status, 'pending');
  const c = await post(boss, '/m/beta-admin/testers/desktop/clear');
  assert.equal(c.body.month, 'declined');
  assert.equal((await monthOf(ann)).status, 'declined');
  assert.equal(await audits('beta_tester_of_phase_clear'), 3);
  // Named again (any phase): the month taken back goes back to waiting, still one row.
  const again = await name(boss, 'tablet', ann.id);
  assert.equal(again.body.month.given, 1);
  assert.equal((await monthOf(ann)).status, 'pending');
  assert.equal((await w.db.prepare("select count(*) as n from builder_rewards where profile_id = ?1 and level = 'tester_of_phase'").bind(ann.id).first()).n, 1);
  assert.equal((await post(boss, '/m/beta-admin/testers/tablet/clear')).body.month, 'declined');
});

test('the cap holds: a member with every month already gets no Tester of the Phase month', async () => {
  const at = new Date().toISOString();
  await w.db.prepare(`insert into builder_rewards (id, profile_id, level, kind, detail, path, months, status, created_at, track)
    values (?1, ?2, 'step_1', 'free_time', '', 'talent', 12, 'pending', ?3, 'pilot')`).bind(crypto.randomUUID(), cat.id, at).run();
  await w.db.prepare("update profiles set created_at = '2027-02-01T12:00:00.000Z' where id = ?1").bind(cat.id).run();
  const r = await name(boss, 'tablet', cat.id);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.month, { given: 0, waiting: 'cap' });
  assert.equal(await monthOf(cat), null);
  assert.equal((await post(boss, '/m/beta-admin/testers/tablet/month')).status, 400);
});

test('bad input is refused', async () => {
  const ai = await person('member', { ai: true });
  assert.equal((await name(boss, 'summer', ann.id)).status, 400);
  assert.equal((await name(boss, 'release_candidate', 'not-an-id')).status, 400);
  assert.equal((await name(boss, 'release_candidate', crypto.randomUUID())).status, 400, 'nobody by that id');
  assert.equal((await name(boss, 'release_candidate', ai.id)).status, 400, 'not an AI member');
  assert.equal((await post(boss, '/m/beta-admin/testers/summer/clear')).status, 404);
});

test('only real, active members: demo, deleted, trashed and hibernated accounts are refused and left off the list', async () => {
  const demo = await person(); const gone = await person(); const binned = await person(); const asleep = await person();
  await w.db.batch([
    w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demo.id),
    w.db.prepare("update profiles set deleted_at = '2026-12-01T00:00:00Z' where id = ?1").bind(gone.id),
    w.db.prepare("update profiles set trashed_at = '2026-12-01T00:00:00Z' where id = ?1").bind(binned.id),
    w.db.prepare("insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, '2026-09-01T00:00:00Z', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')").bind(asleep.id),
  ]);
  for (const who of [demo, gone, binned, asleep]) await points(who, 'release_candidate', 99);
  const list = (await get(boss, '/m/beta-admin/desk')).body.phases.find((p) => p.id === 'release_candidate').candidates.map((c) => c.profile_id);
  for (const who of [demo, gone, binned, asleep]) assert.ok(!list.includes(who.id));
  for (const who of [demo, gone, binned]) assert.equal((await name(boss, 'release_candidate', who.id)).status, 400);
  const r = await name(boss, 'release_candidate', asleep.id);
  assert.equal(r.status, 400);
  assert.match(r.body.errors[0], /hibernated/);
});
