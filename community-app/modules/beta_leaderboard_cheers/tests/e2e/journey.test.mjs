// Cheers end to end: with the leaderboard and cheers on, one member cheers another over HTTP through the real Worker,
// and the board shows it.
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
  await w.db.prepare(`insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on) values (?1, ?2, 'bug', ?3, 'bug_minor', 5, ?4, ?5)`)
    .bind(crypto.randomUUID(), id, id, new Date().toISOString(), new Date().toISOString().slice(0, 10)).run();
  return { id, token };
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a cheer shows on the board', async () => {
  const ann = await session('Ann');
  const ben = await session('Ben');
  for (const s of ['beta_leaderboard_cheers', 'beta_leaderboard', 'beta_hq', 'beta_builder_scorecard', 'beta_points']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  assert.equal((await w.call('/m/beta-leaderboard-cheers/cheers', { method: 'POST', token: ann.token, body: { to: ben.id } })).status, 200);
  const b = (await w.call('/m/beta-leaderboard/board?tab=all', { token: ann.token })).body;
  assert.equal(b.rows.find((r) => r.name === 'Ben').cheers, 1);
  assert.equal(b.cheered_today.profile_id, ben.id);
});
