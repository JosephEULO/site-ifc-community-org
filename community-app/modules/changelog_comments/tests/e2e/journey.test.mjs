// Changelog comments end to end: with the changelog and comments on, a member comments on a published fix, adds 👏 and
// taps ✓ Works for me over HTTP through the real Worker, and a guest sees the counts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (name, role) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, `${id.slice(0, 6)}@example.test`, name, 'j' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a member joins in, a guest sees the counts', async () => {
  const boss = await session('Boss', 'super_admin');
  const ann = await session('Ann', 'member');
  for (const s of ['changelog', 'changelog_comments']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  const add = await w.call('/m/changelog/items', { method: 'POST', token: boss.token, body: { kind: 'fix', title: 'Uploads resume', shipped_on: '2027-01-06' } });
  await w.call(`/m/changelog/items/${add.body.id}/publish`, { method: 'POST', token: boss.token, body: { published: true } });
  const id = add.body.id;
  assert.equal((await w.call(`/m/changelog-comments/items/${id}/comments`, { method: 'POST', token: ann.token, body: { body: 'Works great now!' } })).status, 200);
  assert.equal((await w.call(`/m/changelog-comments/items/${id}/clap`, { method: 'PUT', token: ann.token, body: { on: true } })).status, 200);
  assert.equal((await w.call(`/m/changelog-comments/items/${id}/works`, { method: 'PUT', token: ann.token, body: { on: true } })).status, 200);
  const page = (await w.call('/m/changelog/items')).body;
  assert.deepEqual(page.items[0].counts, { comments: 1, claps: 1, works: 1 });
});
