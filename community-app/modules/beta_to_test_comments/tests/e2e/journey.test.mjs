// Pilot HQ › To test comments end to end: a member's journey through the real Worker over HTTP, from switched off to a
// thread with the team's answer. (This repo has no browser test runner; the screen is covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role, 'community').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a visitor is asked to sign in', async () => {
  for (const s of ['beta_hq', 'beta_to_test', 'beta_to_test_comments', 'beta_builder_scorecard']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  assert.equal((await w.call('/m/beta-to-test-comments/items/desktop-post')).status, 401);
});

test('from switched off to a thread with the team’s answer', async () => {
  const member = await session('member');
  const boss = await session('super_admin');
  await w.db.prepare("update community_modules set enabled = 0 where id = 'beta_to_test_comments'").run();
  assert.equal((await w.call('/m/beta-to-test-comments/items/desktop-post', { token: member })).status, 404);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'beta_to_test_comments'").run();
  const asked = await w.call('/m/beta-to-test-comments/items/desktop-post', { method: 'POST', token: member, body: { body: 'Where does Edit live on a post?' } });
  assert.equal(asked.status, 200);
  await w.call('/m/beta-to-test-comments/items/desktop-post', { method: 'POST', token: boss, body: { body: 'Under the three dots on your post.' } });
  const t = (await w.call('/m/beta-to-test-comments/items/desktop-post', { token: member })).body;
  assert.deepEqual(t.comments.map((c) => [c.body, c.author.team]), [['Where does Edit live on a post?', false], ['Under the three dots on your post.', true]]);
  assert.equal((await w.call(`/m/beta-to-test-comments/comments/${asked.body.id}/remove`, { method: 'POST', token: member })).status, 200);
  assert.equal((await w.call('/m/beta-to-test-comments/items/desktop-post', { token: member })).body.comments.length, 1);
});
