// The leaderboard end to end: switched on with Pilot HQ, Pilot Builder points and Pilot points, a member's confirmed
// bug puts them on the board over HTTP through the real Worker, and leaving Top Builders takes them off it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (name) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, 'member')")
    .bind(id, `${id.slice(0, 6)}@example.test`, name, 'j' + id.slice(0, 8)).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('from switched off to on the board and off it again', async () => {
  const ann = await session('Ann');
  assert.equal((await w.call('/m/beta-leaderboard/board', { token: ann.token })).status, 404);
  for (const s of ['beta_leaderboard', 'beta_hq', 'beta_builder_scorecard', 'beta_points']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  await w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on)
    values (?1, ?2, 'bug', 'b1', 'bug_minor', 5, ?3, ?4)`).bind(crypto.randomUUID(), ann.id, new Date().toISOString(), new Date().toISOString().slice(0, 10)).run();
  const all = (await w.call('/m/beta-leaderboard/board?tab=all', { token: ann.token })).body;
  assert.deepEqual(all.rows.map((r) => [r.name, r.points]), [['Ann', 5]]);
  assert.equal((await w.call('/builder/me/prefs', { method: 'PUT', token: ann.token, body: { hide_from_top: true } })).status, 200);
  const after = (await w.call('/m/beta-leaderboard/board?tab=all', { token: ann.token })).body;
  assert.deepEqual(after.rows, []);
  assert.equal(after.hidden, true);
});
