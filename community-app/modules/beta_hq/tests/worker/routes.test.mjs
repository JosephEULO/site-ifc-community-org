// Pilot HQ (beta_hq) in the real Worker (Miniflare) with every migration applied: off until it and Pilot Builder points are
// on, then a member's own scorecard: their stage, Pilot points, step and the months those steps are worth.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { standing } from '../../../../cloudflare/data/src/public.js';

let w;
const session = async (createdAt = new Date().toISOString()) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, created_at) values (?1, ?2, 'Test', ?3, 'member', ?4)")
    .bind(id, `hq.${id.slice(0, 6)}@example.test`, 'h' + id.slice(0, 8), createdAt).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const give = (who, points) => w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on)
  values (?1, ?2, 'bug', ?3, 'bug_major', ?4, ?5, ?6)`).bind(crypto.randomUUID(), who.id, crypto.randomUUID(), points, new Date().toISOString(), new Date().toISOString().slice(0, 10)).run();
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('the steps: 12 for Founding Members, 6 for Pilot Members, then up to 4 bonus steps every 100 points; capped months', () => {
  const f = standing('founding', 0);
  assert.equal(f.base_steps, 12);
  assert.equal(f.steps.length, 16);
  assert.deepEqual(f.steps.slice(11, 13).map((s) => [s.kind, s.points]), [['step', 700], ['bonus', 800]]);
  assert.equal(f.cap, 18);
  const p = standing('pilot', 270);
  assert.equal(p.base_steps, 6);
  assert.equal(p.step, 6);
  assert.equal(p.next_kind, 'bonus');
  assert.equal(p.next_points, 360);
  assert.equal(p.to_next, 90);
  assert.equal(p.months, 6);
  assert.equal(standing('pilot', 10_000).months, 10, 'every step reached: 6 + 4 bonus');
  assert.equal(standing('founding', 10_000).months, 16, 'the every-phase and Tester of the Phase months are decided later');
  assert.equal(standing('pilot', 24).step, 0);
  assert.equal(standing('pilot', 25).step, 1);
});

test('off until Pilot HQ and Pilot Builder points are on; guests are asked to sign in', async () => {
  const m = await session();
  assert.equal((await w.call('/m/beta-hq/me', { token: m.token })).status, 404);
  await switchTo('beta_hq', true);
  assert.equal((await w.call('/m/beta-hq/me', { token: m.token })).status, 404, 'its parent is off');
  await switchTo('beta_builder_scorecard', true);
  assert.equal((await w.call('/m/beta-hq/me', { token: m.token })).status, 200);
  assert.equal((await w.call('/m/beta-hq/me')).status, 401);
});

test('a member’s scorecard: stage by join date, points only once Pilot points are on', async () => {
  const founder = await session('2026-12-20T12:00:00.000Z');
  const pilot = await session('2027-01-02T12:00:00.000Z');
  await give(founder, 110);
  let me = (await w.call('/m/beta-hq/me', { token: founder.token })).body;
  assert.equal(me.stage, 'founding');
  assert.equal(me.points_on, false);
  assert.equal(me.points, null);
  assert.equal(me.boost_now, null);
  assert.equal(me.standing.step, 0);
  await switchTo('beta_points', true);
  me = (await w.call('/m/beta-hq/me', { token: founder.token })).body;
  assert.equal(me.points, 110);
  assert.equal(me.standing.step, 3);
  assert.equal(me.standing.months, 3);
  assert.equal(me.standing.next_points, 150);
  assert.ok(me.boost_now && 'bug_bash' in me.boost_now);
  const p = (await w.call('/m/beta-hq/me', { token: pilot.token })).body;
  assert.equal(p.stage, 'pilot');
  assert.equal(p.standing.cap, 12);
  assert.equal(p.points, 0);
});
