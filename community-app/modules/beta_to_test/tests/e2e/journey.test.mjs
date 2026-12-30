// To test end to end: the Super Admin adds an item for phase 1, a member finds it, says it works on a computer and on a
// phone, then changes their mind about the phone; points follow, through the real Worker over HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'j' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('from switched off to a finished item', async () => {
  const boss = await session('super_admin');
  const member = await session('member');
  assert.equal((await w.call('/m/beta-to-test/items', { token: member })).status, 404);
  for (const s of ['beta_hq', 'beta_to_test', 'beta_builder_scorecard', 'beta_points']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(s).run();
  await w.db.prepare("update beta_phases set starts_on = case id when 'desktop' then '2020-01-01' else '2099-0' || position || '-01' end, ends_on = case id when 'desktop' then '2020-01-20' else '2099-0' || position || '-20' end").run();
  const add = await w.call('/m/beta-to-test/items', { method: 'POST', token: boss, body: { phase_id: 'desktop', title: 'Open the new Help page', link: '/help' } });
  assert.equal(add.status, 200);
  const list = (await w.call('/m/beta-to-test/items?phase=desktop', { token: member })).body;
  const item = list.items.find((i) => i.id === add.body.id);
  assert.equal(item.link, '/help');
  const say = (device, answer) => w.call(`/m/beta-to-test/items/${item.id}/answer`, { method: 'PUT', token: member, body: { device, answer } });
  assert.equal((await say('desktop', 'works')).body.points, 4);
  assert.equal((await say('mobile', 'works')).body.points, 4);
  await say('mobile', 'skip');
  const after = (await w.call('/m/beta-to-test/items?phase=desktop', { token: member })).body;
  assert.equal(after.used_today, 4);
  assert.equal(after.items.find((i) => i.id === item.id).mine.mobile.answer, 'skip');
});
