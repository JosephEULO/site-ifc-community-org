// beta_admin end to end over HTTP in the real Worker: a visitor is asked to sign in; with every switch on, the Super Admin
// opens the Pilot desk, names a Tester of the Phase, approves their month and sees the free month start.
// (This repo has no browser test runner; the screen is covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
async function person(role) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, `Sample ${role}`, 'j' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a visitor is asked to sign in', async () => {
  for (const id of ['beta_admin', 'beta_builder_scorecard', 'beta_points']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(id).run();
  assert.equal((await w.call('/m/beta-admin/desk')).status, 401);
});

test('the Super Admin names a Tester of the Phase, approves the month, and a free Collective+ month starts', async () => {
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('beta_rewards', 1)").run();
  const boss = await person('super_admin');
  const ann = await person('member');
  await w.call('/builder/me/prefs', { method: 'PUT', token: ann.token, body: { reward_path: 'talent' } });
  const desk = await w.call('/m/beta-admin/desk', { token: boss.token });
  assert.equal(desk.status, 200);
  assert.equal(desk.body.rewards_on, true);
  const named = await w.call('/m/beta-admin/testers', { method: 'POST', token: boss.token, body: { phase_id: 'desktop', profile_id: ann.id, note: 'Thorough' } });
  assert.equal(named.status, 200);
  const pending = (await w.call('/m/beta-admin/desk', { token: boss.token })).body.pending.find((p) => p.profile_id === ann.id);
  assert.equal(pending.level, 'tester_of_phase');
  assert.equal((await w.call(`/admin/builder/rewards/${pending.id}`, { method: 'POST', token: boss.token, body: { decision: 'approve' } })).status, 200);
  const extra = await w.db.prepare("select * from collective_plus_extras where profile_id = ?1 and tier = 'talent' and source = 'reward'").bind(ann.id).first();
  assert.ok(extra, 'a free Collective+ Talent month started');
  assert.equal((await w.db.prepare('select count(*) as n from billing_customers where profile_id = ?1').bind(ann.id).first()).n, 0, 'nothing was charged');
});
