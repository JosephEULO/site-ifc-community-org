// Audit M4: a Super Admin taking over a member's sign-in, and every "View as", is written to the audit log with who, what,
// when, and for View as, when it ended. Both show in Admin's audit log under the "access" area.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w; let n = 0;
async function person({ name = 'Test Person', role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'aud' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  const handle = 'aud' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}, headers = {}) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const line = (id) => w.db.prepare('select * from audit_log where id = ?1').bind(id).first();

let admin; let admin2; let ana;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Ada Admin', role: 'super_admin' });
  admin2 = await person({ name: 'Bo Admin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes' });
});
after(async () => { await w?.mf.dispose(); });

test('taking over a member’s sign-in is logged as access / sign_in_takeover, with who, which member and when', async () => {
  const t0 = new Date().toISOString();
  const r = await post(admin, `/admin/members/${ana.id}/sign-in`, { kind: 'email', email: 'ana.new@example.test' });
  assert.deepEqual(r.body, { ok: true });
  const row = await w.db.prepare("select * from audit_log where action = 'sign_in_takeover' order by id desc").first();
  assert.equal(row.area, 'access');
  assert.equal(row.actor_id, admin.id);
  assert.equal(row.target_kind, 'member');
  assert.equal(row.target_id, ana.id);
  assert.equal(row.summary, "Changed Ana Reyes's sign-in email");
  assert.ok(row.at >= t0);
});

test('View as: start and end are two audit lines (who, which level, when it began and ended)', async () => {
  const start = await post(admin, '/admin/view-as/start', { level: 'talent' });
  assert.equal(start.status, 200);
  assert.equal(typeof start.body.id, 'number');
  const s = await line(start.body.id);
  assert.deepEqual([s.area, s.action, s.actor_id, s.target_kind, s.target_id, s.summary], ['access', 'view_as_start', admin.id, 'view_as', 'talent', 'Started View as: Collective+ Talent']);
  assert.equal(JSON.parse(s.after).started_at, start.body.startedAt);

  const end = await post(admin, '/admin/view-as/end', { id: start.body.id });
  assert.deepEqual(end.body, { ok: true });
  const e = await w.db.prepare("select * from audit_log where action = 'view_as_end' and target_id = ?1").bind(String(start.body.id)).first();
  assert.equal(e.area, 'access');
  assert.equal(e.actor_id, admin.id);
  assert.match(e.summary, /^Ended View as: Collective\+ Talent \(after \d+ min\)$/);
  assert.equal(JSON.parse(e.before).started_at, start.body.startedAt);
  assert.ok(JSON.parse(e.after).ended_at >= start.body.startedAt);

  // Ending twice writes one line only.
  assert.deepEqual((await post(admin, '/admin/view-as/end', { id: start.body.id })).body, { ok: true, already: true });
  assert.equal((await w.db.prepare("select count(*) as c from audit_log where action = 'view_as_end' and target_id = ?1").bind(String(start.body.id)).first()).c, 1);
});

test('View as as a Visitor is logged too', async () => {
  const start = await post(admin, '/admin/view-as/start', { level: 'visitor' });
  assert.equal((await line(start.body.id)).summary, 'Started View as: Visitor');
});

test('only a Super Admin may log View as; only the one who began it may end it; bad input is refused', async () => {
  const ben = await person({ name: 'Ben Okafor' }); // Ana was signed out everywhere by the takeover above
  assert.equal((await post(ben, '/admin/view-as/start', { level: 'studio' })).status, 403);
  assert.equal((await post(null, '/admin/view-as/start', { level: 'studio' })).status, 401);
  assert.deepEqual((await post(admin, '/admin/view-as/start', { level: 'emperor' })).body.errors, ['Choose a level to view the site as.']);
  const start = await post(admin, '/admin/view-as/start', { level: 'studio' });
  assert.deepEqual((await post(admin2, '/admin/view-as/end', { id: start.body.id })).body.errors, ['That View as session was not found.']);
  assert.deepEqual((await post(admin, '/admin/view-as/end', { id: 'nope' })).body.errors, ['That View as session was not found.']);
  // An id that is some other audit line, not a View as start.
  const other = await w.db.prepare("select id from audit_log where action = 'sign_in_takeover'").first();
  assert.deepEqual((await post(admin, '/admin/view-as/end', { id: other.id })).body.errors, ['That View as session was not found.']);
});

test('Admin’s audit log lists these lines under the access area', async () => {
  const log = (await w.call('/admin/audit', { token: admin.token })).body;
  const access = log.filter((r) => r.area === 'access');
  assert.ok(access.some((r) => r.summary === "Changed Ana Reyes's sign-in email" && r.actor?.id === admin.id));
  assert.ok(access.some((r) => r.summary === 'Started View as: Collective+ Talent'));
  assert.ok(access.some((r) => /^Ended View as: Collective\+ Talent/.test(r.summary)));
});
