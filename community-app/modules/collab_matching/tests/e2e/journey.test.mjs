// collab_matching end to end: the whole journey through the real Worker over HTTP, from switched off to a newer member
// joining a team. (This repo has no browser test runner; the screens are covered by tests/ui.) Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const B = '/m/collab-matching';
const person = async (tier, extra = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, `m.${id.slice(0, 6)}@example.test`, extra.name ?? 'Test', 'h' + id.slice(0, 8), extra.role ?? 'member', tier, extra.location ?? '').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert into roles (id, label, category_id) values ('sound', 'Sound Mixer', 'crew')"),
  ]);
});
after(() => w?.mf.dispose());

test('a visitor is asked to sign in once it is on; nothing answers while it has no switch row', async () => {
  assert.equal((await w.call(`${B}/projects`)).status, 404);
  await w.db.prepare("insert into community_modules (id, enabled) values ('collab_matching', 1) on conflict (id) do update set enabled = 1").run();
  assert.equal((await w.call(`${B}/projects`)).status, 401);
});

test('an owner welcomes beginners, a newer member finds the project, offers to help, and joins the team', async () => {
  await w.db.prepare("insert into community_modules (id, enabled) values ('collab_matching', 1) on conflict (id) do update set enabled = 1").run();
  const owner = await person('filmmaker', { name: 'Ada Owner', location: 'Testcity' });
  const pid = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id, location) values (?1, 'project', 'Testcity Nights', 'idea', 'A short.', ?2, 'Testcity')").bind(pid, owner.id).run();

  // The owner sees the project in "Your projects", not marked yet, and marks it.
  const mine = await w.call(`${B}/mine`, { token: owner.token });
  assert.deepEqual(mine.body.map((p) => [p.id, p.welcome]), [[pid, false]]);
  assert.equal((await w.call(`${B}/projects/${pid}/welcome`, { method: 'POST', token: owner.token, body: { on: true, learnRoles: ['sound'], note: 'Weekends.' } })).status, 200);

  // A newer member who works in sound finds it by the role filter and the place filter.
  const newbie = await person('storyteller', { name: 'Bo Newer', location: 'Testcity' });
  const byRole = await w.call(`${B}/projects?role=sound`, { token: newbie.token });
  assert.ok(byRole.body.projects.some((p) => p.id === pid));
  assert.equal((await w.call(`${B}/projects?near=Elsewhere`, { token: newbie.token })).body.projects.length, 0);
  const welcome = await w.call(`${B}/projects/${pid}/welcome`, { token: newbie.token });
  assert.deepEqual([welcome.body.welcome, welcome.body.canEdit], [true, false]);

  // "I'd like to help", then the owner sees one offer waiting and accepts it; the member is on the team.
  const check = await w.call(`${B}/projects/${pid}/help`, { method: 'POST', token: newbie.token, body: { roleId: 'sound', role: 'Sound' } });
  assert.deepEqual([check.status, check.body.role], [200, 'Sound Mixer']);
  const req = await w.call(`/projects/${pid}/join-requests`, { method: 'POST', token: newbie.token, body: { role: check.body.role, message: 'I would love to learn sound.' } });
  assert.equal(req.status, 200, JSON.stringify(req.body));
  const sent = await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: newbie.token, body: { requestId: req.body, roleId: 'sound' } });
  assert.equal(sent.status, 200);
  const n = await w.db.prepare("select kind from notifications where profile_id = ?1").bind(owner.id).first();
  assert.equal(n.kind, 'join_request');
  assert.equal((await w.call(`${B}/mine`, { token: owner.token })).body[0].waiting, 1);
  assert.equal((await w.call(`/join-requests/${sent.body.requestId}/answer`, { method: 'POST', token: owner.token, body: { accept: true } })).status, 200);
  const after = await w.call(`${B}/projects`, { token: newbie.token });
  assert.equal(after.body.projects.find((p) => p.id === pid).onTeam, true);
  assert.equal((await w.call(`${B}/mine`, { token: owner.token })).body[0].waiting, 0);
});
