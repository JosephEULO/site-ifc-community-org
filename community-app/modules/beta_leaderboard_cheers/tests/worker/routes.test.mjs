// Leaderboard cheers (beta_leaderboard_cheers) in the real Worker (Miniflare) with every migration applied: off until
// it, the leaderboard, Pilot HQ and Pilot Builder points are on; one cheer a day in all, never to yourself or to someone
// who left Top Builders; taking it back; the counts on the board; and no points for cheering.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
let n = 0;
async function person(name) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')")
    .bind(id, `ch${n}@example.test`, name, `chcheer${n}`).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  await w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on) values (?1, ?2, 'bug', ?3, 'bug_minor', 5, ?4, ?5)`)
    .bind(crypto.randomUUID(), id, `b${n}`, new Date(Date.now() + n).toISOString(), new Date().toISOString().slice(0, 10)).run();
  return { id, token };
}
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const cheer = (who, to) => w.call('/m/beta-leaderboard-cheers/cheers', { method: 'POST', token: who?.token, body: { to: to?.id ?? to } });
const takeBack = (who) => w.call('/m/beta-leaderboard-cheers/cheers/today', { method: 'DELETE', token: who?.token });
const board = async (who) => (await w.call('/m/beta-leaderboard/board?tab=all', { token: who.token })).body;
const pointsOf = async (who) => (await w.db.prepare('select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null').bind(who.id).first()).n;

let ann; let ben; let cara; let quiet;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  ann = await person('Ann');
  ben = await person('Ben');
  cara = await person('Cara');
  quiet = await person('Quiet');
  await w.db.prepare('insert into builder_prefs (profile_id, hide_from_top, updated_at) values (?1, 1, ?2)').bind(quiet.id, new Date().toISOString()).run();
});
after(() => w?.mf.dispose());

test('off until cheers, the leaderboard, Pilot HQ and Pilot Builder points are all on', async () => {
  assert.equal((await cheer(ann, ben)).status, 404);
  await switchTo('beta_leaderboard_cheers', true);
  assert.equal((await cheer(ann, ben)).status, 404, 'the leaderboard is off');
  await switchTo('beta_leaderboard', true);
  assert.equal((await cheer(ann, ben)).status, 404, 'Pilot HQ is off');
  await switchTo('beta_hq', true);
  assert.equal((await cheer(ann, ben)).status, 404, 'Pilot Builder points are off');
  await switchTo('beta_builder_scorecard', true);
  await switchTo('beta_points', true);
  assert.equal((await cheer(null, ben)).status, 401, 'guests can’t cheer');
  await switchTo('beta_leaderboard', false);
  assert.equal((await cheer(ann, ben)).status, 404, 'the leaderboard off again, Pilot HQ on: still no cheers');
  await switchTo('beta_leaderboard', true);
});

test('one cheer a day, never to yourself or someone who left Top Builders, and it earns nothing', async () => {
  const before = await pointsOf(ben);
  assert.equal((await cheer(ann, ann)).status, 400);
  assert.equal((await cheer(ann, quiet)).status, 404);
  assert.equal((await cheer(ann, 'not-an-id')).status, 400);
  const r = await cheer(ann, ben);
  assert.equal(r.status, 200);
  assert.equal(r.body.cheers, 1);
  assert.equal((await cheer(ann, ben)).status, 409, 'once is enough for today');
  const again = await cheer(ann, cara);
  assert.equal(again.status, 409);
  assert.match(again.body.errors[0], /Take that cheer back/);
  assert.equal(await pointsOf(ben), before, 'cheers earn no points');
  assert.equal(await pointsOf(ann), 5);
});

test('the board shows everyone’s cheers and who you cheered today; taking it back frees today’s cheer', async () => {
  const b = await board(ann);
  assert.equal(b.cheers_on, true);
  assert.equal(b.cheered_today.name, 'Ben');
  assert.equal(b.rows.find((r) => r.name === 'Ben').cheers, 1);
  assert.equal(b.rows.find((r) => r.name === 'Cara').cheers, 0);
  assert.equal((await takeBack(ann)).body.removed, true);
  assert.equal((await takeBack(ann)).body.removed, false);
  assert.equal((await board(ann)).cheered_today, null);
  assert.equal((await cheer(ann, cara)).status, 200);
  assert.equal((await cheer(ben, cara)).body.cheers, 2, 'each member has their own cheer a day');
  const c = await board(cara);
  assert.equal(c.rows.find((r) => r.name === 'Cara').cheers, 2);
  assert.equal(c.rows.find((r) => r.name === 'Ben').cheers, 0);
});

test('switched off again: no cheers on the board and none taken', async () => {
  await switchTo('beta_leaderboard_cheers', false);
  const b = await board(ann);
  assert.equal(b.cheers_on, false);
  assert.equal(b.rows[0].cheers, undefined);
  assert.equal((await cheer(cara, ann)).status, 404);
});
