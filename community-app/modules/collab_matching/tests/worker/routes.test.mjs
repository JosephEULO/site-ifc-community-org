// collab_matching's data-service routes, in the real Worker (Miniflare) with every migration applied. Made-up people and
// places only (Testcity, Otherville).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const B = '/m/collab-matching';

/** A member with a session: { id, token }. */
const person = async ({ role = 'member', tier = 'community', location = '', roles = [] } = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + id.slice(0, 4), 'h' + id.slice(0, 8), role, tier, location).run();
  for (const [i, r] of roles.entries()) await w.db.prepare('insert into profile_roles (profile_id, role_id, rank) values (?1, ?2, ?3)').bind(id, r, i + 1).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const project = async (owner, { title = 'Night Falls', location = 'Testcity', kind = 'project', status = 'open' } = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id, location, status) values (?1, ?2, ?3, 'idea', 'A short at night', ?4, ?5, ?6)")
    .bind(id, kind, title, owner.id, location, status).run();
  return id;
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const mark = (who, pid, body = { on: true, learnRoles: ['camera'], note: 'We shoot weekends.' }) => w.call(`${B}/projects/${pid}/welcome`, { method: 'POST', token: who.token, body });
/** "I'd like to help" as the app sends it (client/api.ts offerHelp): this module's check, the site's own join path, then the record. */
const help = async (who, pid, { roleId = 'camera', role = 'Camera', message = 'Hi, I am new and keen to learn.' } = {}) => {
  const check = await w.call(`${B}/projects/${pid}/help`, { method: 'POST', token: who.token, body: { roleId, role } });
  if (check.status !== 200) return check;
  const sent = await w.call(`/projects/${pid}/join-requests`, { method: 'POST', token: who.token, body: { role: check.body.role, message } });
  if (sent.status !== 200) return sent;
  const rec = await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: who.token, body: { requestId: sent.body, roleId } });
  assert.equal(rec.status, 200, JSON.stringify(rec.body));
  return rec;
};

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert into roles (id, label, category_id) values ('camera', 'Camera Operator', 'crew'), ('sound', 'Sound Mixer', 'crew'), ('gaffer', 'Gaffer', 'crew')"),
  ]);
});
after(() => w?.mf.dispose());

test('no switch row: every route answers 404 module_off, the Super Admin too; off keeps it closed for members', async () => {
  const m = await person({ tier: 'storyteller' });
  const admin = await person({ role: 'super_admin' });
  for (const who of [m, admin]) {
    const r = await w.call(`${B}/projects`, { token: who.token });
    assert.deepEqual([r.status, r.body.error], [404, 'module_off']);
  }
  await setSwitch('collab_matching', false);
  assert.equal((await w.call(`${B}/projects`, { token: m.token })).status, 404);
  assert.equal((await w.call(`${B}/projects`, { token: admin.token })).status, 200);
});

test('Projects off holds it off too (it is a feature of Projects); visitors are asked to sign in', async () => {
  await setSwitch('collab_matching', true);
  const m = await person({ tier: 'storyteller' });
  await setSwitch('projects', false);
  assert.equal((await w.call(`${B}/projects`, { token: m.token })).status, 404);
  await setSwitch('projects', true);
  assert.equal((await w.call(`${B}/projects`, { token: m.token })).status, 200);
  // Every route answers a visitor with a plain 401 (no table is read).
  for (const path of ['/projects', '/for-me', '/mine', '/roles']) {
    const r = await w.call(`${B}${path}`);
    assert.equal(r.status, 401, path);
    assert.equal(typeof r.body, 'object', path);
  }
  // A Community member: the list as a preview, picks refused cleanly, own projects fine.
  const community = await person();
  const pick = await w.call(`${B}/for-me`, { token: community.token });
  assert.deepEqual([pick.status, pick.body.error], [403, 'level_needed']);
  assert.equal((await w.call(`${B}/mine`, { token: community.token })).status, 200);
});

test('owner marks a project; Emerging members see it with its roles and note; Community sees a preview and cannot offer', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner, { title: 'Marked one' });
  const r = await mark(owner, pid);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const emerging = await person({ tier: 'storyteller' });
  const list = await w.call(`${B}/projects`, { token: emerging.token });
  assert.equal(list.body.access, 'full');
  const p = list.body.projects.find((x) => x.id === pid);
  assert.deepEqual(p.learnRoles, [{ id: 'camera', label: 'Camera Operator' }]);
  assert.equal(p.note, 'We shoot weekends.');
  const community = await person({ tier: 'community' });
  const preview = await w.call(`${B}/projects`, { token: community.token });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.access, 'view');
  assert.ok(preview.body.projects.some((x) => x.id === pid));
  const no = await help(community, pid);
  assert.deepEqual([no.status, no.body.error], [403, 'level_needed']);
});

test('only the owner (or the Super Admin, audited) can mark; roles must exist; at most 8', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person();
  const pid = await project(owner);
  const other = await person({ tier: 'studio' });
  assert.equal((await mark(other, pid)).status, 403);
  assert.equal((await mark(owner, pid, { on: true, learnRoles: ['nope'], note: '' })).status, 400);
  assert.equal((await mark(owner, pid, { on: true, learnRoles: Array.from({ length: 9 }, (_, i) => 'r' + i), note: '' })).status, 400);
  assert.equal((await mark(owner, pid, { on: true, learnRoles: [], note: 'x'.repeat(281) })).status, 400);
  const admin = await person({ role: 'super_admin' });
  assert.equal((await mark(admin, pid, { on: true, learnRoles: ['sound'], note: '' })).status, 200);
  const audit = await w.db.prepare("select summary, target_id from audit_log where target_id = ?1").bind(pid).all();
  assert.equal(audit.results.length, 1);
  assert.match(audit.results[0].summary, /Beginners welcome/);
  // The owner's own change is not a staff action: no audit line.
  assert.equal((await mark(owner, pid, { on: false, learnRoles: [], note: '' })).status, 200);
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where target_id = ?1").bind(pid).first()).n, 1);
});

test('hidden, trashed, closed, challenge, reported, demo-owned, blocked and hibernated never appear', async () => {
  await setSwitch('collab_matching', true);
  const viewer = await person({ tier: 'storyteller' });
  const make = async (title, opts = {}) => { const o = await person(); const id = await project(o, { title, ...opts }); await mark(o, id); return { o, id }; };
  const ok = await make('Visible');
  const hidden = await make('Hidden'); await w.db.prepare('update projects set hidden_at = ?2 where id = ?1').bind(hidden.id, new Date().toISOString()).run();
  const trashed = await make('Trashed'); await w.db.prepare('update projects set trashed_at = ?2 where id = ?1').bind(trashed.id, new Date().toISOString()).run();
  const closed = await make('Closed'); await w.db.prepare("update projects set status = 'closed' where id = ?1").bind(closed.id).run();
  const reported = await make('Reported');
  await w.db.prepare("insert into project_reports (project_id, reporter_id, reason, status) values (?1, ?2, 'spam', 'open')").bind(reported.id, viewer.id).run();
  const ownerTrashed = await make('Owner trashed'); await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(ownerTrashed.o.id, new Date().toISOString()).run();
  const ownerDeleted = await make('Owner deleted'); await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(ownerDeleted.o.id, new Date().toISOString()).run();
  const demo = await make('Demo owner'); await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demo.o.id).run();
  const blocked = await make('Blocked'); await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(blocked.o.id, viewer.id).run();
  const hib = await make('Hibernated');
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(hib.o.id, new Date().toISOString()).run();
  await setSwitch('account_hibernation', true);
  const titles = (await w.call(`${B}/projects`, { token: viewer.token })).body.projects.map((p) => p.title);
  assert.ok(titles.includes('Visible'));
  for (const t of ['Hidden', 'Trashed', 'Closed', 'Reported', 'Owner trashed', 'Owner deleted', 'Demo owner', 'Blocked', 'Hibernated']) assert.ok(!titles.includes(t), t);
  await setSwitch('account_hibernation', false);
  // A challenge can't be marked at all.
  const o = await person();
  const ch = await project(o, { kind: 'challenge' });
  assert.equal((await mark(o, ch)).status, 404);
});

test('"I\'d like to help" sends the owner a join request and a notification; the owner accepts it the usual way', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner, { title: 'Help wanted' });
  await mark(owner, pid);
  const m = await person({ tier: 'storyteller' });
  const r = await help(m, pid);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const req = await w.db.prepare('select * from project_requests where id = ?1').bind(r.body.requestId).first();
  assert.deepEqual([req.project_id, req.requester_id, req.role, req.status], [pid, m.id, 'Camera Operator', 'pending']);
  const n = await w.db.prepare("select kind, link, actor_id from notifications where profile_id = ?1").bind(owner.id).first();
  assert.deepEqual([n.kind, n.link, n.actor_id], ['join_request', `/projects/${pid}`, m.id]);
  // Twice is refused; the list marks it asked; the owner sees it.
  assert.equal((await help(m, pid)).status, 400);
  assert.equal((await w.call(`${B}/projects`, { token: m.token })).body.projects.find((p) => p.id === pid).asked, true);
  const seen = await w.call(`${B}/projects/${pid}/helpers`, { token: owner.token });
  assert.equal(seen.body.length, 1);
  assert.equal(seen.body[0].status, 'pending');
  assert.equal((await w.call(`${B}/projects/${pid}/helpers`, { token: m.token })).status, 403);
  // Accept through the site's own route: the member joins the team.
  const a = await w.call(`/join-requests/${r.body.requestId}/answer`, { method: 'POST', token: owner.token, body: { accept: true } });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.ok(await w.db.prepare('select 1 from project_members where project_id = ?1 and profile_id = ?2').bind(pid, m.id).first());
  assert.equal((await w.call(`${B}/projects/${pid}/helpers`, { token: owner.token })).body[0].status, 'accepted');
});

test('offers are refused on your own project, to an owner who takes no messages, to a blocked owner, and past 5 a day', async () => {
  await setSwitch('collab_matching', true);
  const m = await person({ tier: 'storyteller' });
  const mineId = await project(m); await mark(m, mineId);
  assert.equal((await help(m, mineId)).status, 400);
  const quiet = await person(); const qid = await project(quiet); await mark(quiet, qid);
  await w.db.prepare("insert into account_settings (profile_id, who_can_message) values (?1, 'nobody')").bind(quiet.id).run();
  assert.equal((await help(m, qid)).status, 403);
  const blocker = await person(); const bid = await project(blocker); await mark(blocker, bid);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(m.id, blocker.id).run();
  assert.equal((await help(m, bid)).status, 404);
  for (let i = 0; i < 5; i++) {
    const o = await person(); const id = await project(o, { title: 'Daily ' + i }); await mark(o, id);
    assert.equal((await help(m, id)).status, 200);
  }
  const o = await person(); const id = await project(o, { title: 'Sixth' }); await mark(o, id);
  assert.equal((await help(m, id)).status, 429);
});

test('"Projects that welcome you" ranks by the roles and place the member shows, and leaves out a hidden place', async () => {
  await setSwitch('collab_matching', true);
  const near = await person(); const nearId = await project(near, { title: 'Sound in Otherville', location: 'Otherville' });
  await mark(near, nearId, { on: true, learnRoles: ['sound'], note: '' });
  const far = await person(); const farId = await project(far, { title: 'Gaffer far away', location: 'Elsewhere' });
  await mark(far, farId, { on: true, learnRoles: ['gaffer'], note: '' });
  const m = await person({ tier: 'storyteller', location: 'Otherville, ZZ', roles: ['sound'] });
  const r = await w.call(`${B}/for-me`, { token: m.token });
  assert.equal(r.status, 200);
  const titles = r.body.projects.map((p) => p.title);
  assert.equal(titles[0], 'Sound in Otherville');
  assert.ok(!titles.includes('Gaffer far away'));
  assert.deepEqual(r.body.projects[0].why.roles, ['sound']);
  assert.equal(r.body.projects[0].why.near, true);
  await w.db.prepare('insert into account_settings (profile_id, show_location) values (?1, 0)').bind(m.id).run();
  const hidden = await w.call(`${B}/for-me`, { token: m.token });
  assert.equal(hidden.body.usedPlace, false);
  assert.equal(hidden.body.projects.find((p) => p.id === nearId).why.near, false);
  // Community members get no picks (level needed).
  const c = await person({ roles: ['sound'] });
  assert.equal((await w.call(`${B}/for-me`, { token: c.token })).status, 403);
});

test('turning it off hides it and keeps the data; turning it back on brings it back', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person(); const pid = await project(owner, { title: 'Kept' }); await mark(owner, pid);
  const m = await person({ tier: 'storyteller' });
  await setSwitch('collab_matching', false);
  assert.equal((await w.call(`${B}/projects`, { token: m.token })).status, 404);
  assert.ok(await w.db.prepare('select 1 from collab_matching_projects where project_id = ?1').bind(pid).first());
  await setSwitch('collab_matching', true);
  assert.ok((await w.call(`${B}/projects`, { token: m.token })).body.projects.some((p) => p.id === pid));
});

test('the record step only takes the member\'s own fresh pending request on a Beginners welcome project', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person(); const pid = await project(owner, { title: 'Record check' }); await mark(owner, pid);
  const m = await person({ tier: 'storyteller' });
  const other = await person({ tier: 'storyteller' });
  const sent = await w.call(`/projects/${pid}/join-requests`, { method: 'POST', token: m.token, body: { role: 'Camera', message: 'I would like to join please.' } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal((await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: other.token, body: { requestId: sent.body } })).status, 404);
  assert.equal((await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: m.token, body: { requestId: crypto.randomUUID() } })).status, 404);
  assert.equal((await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: m.token, body: { requestId: sent.body } })).status, 200);
  assert.equal((await w.call(`${B}/projects/${pid}/help/sent`, { method: 'POST', token: m.token, body: { requestId: sent.body } })).status, 404);
});

test('Projects\' own level still applies: with Projects set to Creator, an Emerging member can look but not offer', async () => {
  await setSwitch('collab_matching', true);
  const owner = await person(); const pid = await project(owner, { title: 'Creator only' }); await mark(owner, pid);
  const m = await person({ tier: 'storyteller' });
  await w.db.prepare("insert into module_access (module_id, rule) values ('projects', ?1) on conflict (module_id) do update set rule = excluded.rule")
    .bind(JSON.stringify({ kind: 'min', tier: 'filmmaker', below: 'view' })).run();
  assert.ok((await w.call(`${B}/projects`, { token: m.token })).body.projects.some((p) => p.id === pid));
  const r = await help(m, pid);
  assert.equal(r.status, 403);
  await w.db.prepare("delete from module_access where module_id = 'projects'").run();
});
