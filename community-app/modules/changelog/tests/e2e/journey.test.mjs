// The /changelog end to end: the Super Admin writes a fix that came from a member's confirmed bug report and publishes
// it; a guest reads it over HTTP through the real Worker with the member thanked by name.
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

test('a published fix thanks its reporter', async () => {
  const boss = await session('Boss', 'super_admin');
  const ann = await session('Ann', 'member');
  const bug = crypto.randomUUID();
  await w.db.prepare("insert into bug_reports (id, reporter_id, what_happened, triage) values (?1, ?2, 'The map is blank', 'confirmed')").bind(bug, ann.id).run();
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('changelog', 1)").run();
  const add = await w.call('/m/changelog/items', { method: 'POST', token: boss.token, body: { kind: 'fix', title: 'The map shows again', shipped_on: '2027-01-05', links: [{ kind: 'bug', id: bug }] } });
  assert.equal(add.status, 200);
  await w.call(`/m/changelog/items/${add.body.id}/publish`, { method: 'POST', token: boss.token, body: { published: true } });
  const page = (await w.call('/m/changelog/items')).body;
  assert.equal(page.items[0].title, 'The map shows again');
  assert.deepEqual(page.items[0].credits, [{ name: 'Ann' }]);
});
