// Pilot HQ › Leaderboard (beta_leaderboard) in the real Worker (Miniflare) with every migration applied: off until it,
// Pilot HQ and Pilot Builder points are on; the six tabs and what each counts; who never shows (reversed entries, demo
// and AI accounts, members who left Top Builders); the member's own place; Pilot tabs empty until Pilot points are on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { TABS, TAB_IDS } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member', extra = {}) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_demo, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6, ?7)")
    .bind(id, `lb${n}@example.test`, extra.name ?? `Board ${n}`, `lbboard${n}`, role, extra.demo ? 1 : 0, extra.ai ? 1 : 0).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const today = () => new Date().toISOString().slice(0, 10);
let k = 0;
const points = (who, reason, pts, { kind = 'bug', phase = null, reversed = false } = {}) => w.db.prepare(`insert into builder_points
    (id, profile_id, source_kind, source_id, reason, points, phase_id, created_at, earned_on, reversed_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`)
  .bind(crypto.randomUUID(), who.id, kind, `src-${(k += 1)}`, reason, pts, phase, new Date(Date.now() - 1000 + k).toISOString(), today(), reversed ? new Date().toISOString() : null).run();
const board = async (who, tab) => w.call(`/m/beta-leaderboard/board${tab ? `?tab=${tab}` : ''}`, { token: who?.token });
const names = (r) => r.body.rows.map((x) => x.name);

let ann; let ben; let cara; let demo; let quiet;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  ann = await person('member', { name: 'Ann' });
  ben = await person('member', { name: 'Ben' });
  cara = await person('member', { name: 'Cara' });
  demo = await person('member', { name: 'Demo', demo: true });
  quiet = await person('member', { name: 'Quiet' });
  // The desktop phase runs today; the others are far away.
  await w.db.prepare("update beta_phases set starts_on = '2099-0' || position || '-01', ends_on = '2099-0' || position || '-20'").run();
  await w.db.prepare("update beta_phases set starts_on = ?1, ends_on = ?1 where id = 'desktop'").bind(today()).run();
  await points(ann, 'bug_major', 10, { phase: 'desktop' });
  await points(ann, 'helping', 1, { kind: 'comment' });
  await points(ben, 'to_test_done', 4, { kind: 'to_test', phase: 'desktop' });
  await points(ben, 'bug_minor', 5, { phase: 'mobile' });
  await points(ben, 'best_answer', 3, { kind: 'comment' });
  await points(cara, 'fix_checked', 2, { kind: 'fix', phase: 'desktop' });
  await points(cara, 'idea_accepted', 5, { kind: 'idea' });
  await points(cara, 'bug_critical', 20, { phase: 'desktop', reversed: true });
  await points(demo, 'bug_critical', 20, { phase: 'desktop' });
  await points(quiet, 'bug_critical', 20, { phase: 'desktop' });
  await w.db.prepare('insert into builder_prefs (profile_id, hide_from_top, updated_at) values (?1, 1, ?2)').bind(quiet.id, new Date().toISOString()).run();
});
after(() => w?.mf.dispose());

test('the six tabs are the plan’s', () => {
  assert.deepEqual(TAB_IDS, ['phase', 'helpful', 'collaborators', 'community', 'bugs', 'all']);
  assert.ok(TABS.phase.pilot && TABS.bugs.pilot && TABS.all.pilot && TABS.collaborators.pilot);
  assert.ok(!TABS.helpful.pilot && !TABS.community.pilot);
});

test('off until it, Pilot HQ and Pilot Builder points are all on; guests are asked to sign in', async () => {
  assert.equal((await board(ann)).status, 404, 'no switch row: off');
  await switchTo('beta_leaderboard', true);
  assert.equal((await board(ann)).status, 404, 'Pilot HQ is off');
  await switchTo('beta_hq', true);
  assert.equal((await board(ann)).status, 404, 'Pilot Builder points are off');
  await switchTo('beta_builder_scorecard', true);
  assert.equal((await board(ann)).status, 200);
  assert.equal((await board(null)).status, 401);
});

test('before Pilot points are on, the Pilot tabs are empty and the community tabs count', async () => {
  const phase = await board(ann, 'phase');
  assert.equal(phase.body.points_on, false);
  assert.equal(phase.body.counts, false);
  assert.deepEqual(phase.body.rows, []);
  const helpful = await board(ann, 'helpful');
  assert.equal(helpful.body.counts, true);
  assert.deepEqual(names(helpful), ['Ben', 'Ann']);
});

test('with Pilot points on, each tab counts what it says, and never the hidden, demo or reversed', async () => {
  await switchTo('beta_points', true);
  const phase = await board(ann, 'phase');
  assert.equal(phase.body.phase.id, 'desktop');
  assert.deepEqual(names(phase), ['Ann', 'Ben', 'Cara'], 'phase: desktop entries only; Ben’s mobile bug is left out');
  assert.deepEqual(phase.body.rows.map((r) => r.points), [10, 4, 2]);
  assert.deepEqual(names(await board(ann, 'bugs')), ['Ann', 'Ben']);
  assert.deepEqual(names(await board(ann, 'collaborators')), ['Cara']);
  assert.deepEqual((await board(ann, 'collaborators')).body.rows[0].points, 7);
  assert.deepEqual(names(await board(ann, 'community')), ['Ben', 'Ann']);
  const all = await board(ann, 'all');
  assert.deepEqual(names(all), ['Ann', 'Ben', 'Cara'], 'community points are left out of all-time Pilot points');
  assert.deepEqual(all.body.rows.map((r) => r.points), [10, 9, 7]);
  for (const tab of TAB_IDS) {
    const r = await board(ann, tab);
    assert.ok(!names(r).includes('Demo') && !names(r).includes('Quiet'), tab);
    for (const row of r.body.rows) assert.deepEqual(Object.keys(row).sort(), ['handle', 'me', 'name', 'points', 'profile_id', 'rank'], 'names, handles and points only');
  }
  assert.equal((await board(ann, 'nonsense')).body.tab, 'phase', 'an unknown tab opens This phase');
});

test('a member sees their own place, and that they left the board', async () => {
  const r = await board(ben, 'all');
  assert.deepEqual(r.body.me, { rank: 2, points: 9 });
  assert.equal(r.body.rows.find((x) => x.name === 'Ben').me, true);
  assert.equal(r.body.hidden, false);
  const q = await board(quiet, 'all');
  assert.equal(q.body.hidden, true);
  assert.equal(q.body.me, null);
  assert.equal(r.body.cheers_on, false, 'cheers are their own switch');
  assert.equal(r.body.cheered_today, null);
});

test('no phase running: This phase is empty and says so', async () => {
  await w.db.prepare("update beta_phases set starts_on = '2098-12-01', ends_on = '2098-12-02' where id = 'desktop'").run();
  const r = await board(ann, 'phase');
  assert.equal(r.body.phase, null);
  assert.deepEqual(r.body.rows, []);
  assert.equal(r.body.counts, true);
});
