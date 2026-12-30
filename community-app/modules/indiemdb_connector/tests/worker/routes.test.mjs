// The IndieMDb connector's routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const ORIGIN = 'https://indiemdb.example.test';
const person = async ({ role = 'member', tier = 'community', open = true, name = 'Test Person' } = {}) => {
  const id = crypto.randomUUID();
  const handle = 'p' + id.slice(0, 8);
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${handle}@example.test`, name, handle, role, tier).run();
  await w.db.prepare(`insert into account_settings (profile_id, profile_visible_to) values (?1, ?2)
    on conflict (profile_id) do update set profile_visible_to = excluded.profile_visible_to`).bind(id, open ? 'everyone' : 'members').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, handle, token };
};
const project = async (ownerId, extra = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id, hidden_at, trashed_at) values (?1, ?2, 'project', 'Development', 'A short film.', ?3, ?4, ?5)")
    .bind(id, extra.title ?? 'Night Bus', ownerId, extra.hidden ? new Date().toISOString() : null, extra.trashed ? new Date().toISOString() : null).run();
  return id;
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const dropSwitch = (id) => w.db.prepare('delete from community_modules where id = ?1').bind(id).run();

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', INDIEMDB_ORIGIN: ORIGIN, APP_ORIGIN: 'https://community.example.test' } }); });
after(() => w?.mf.dispose());

test('off: every route answers 404 module_off, the team’s too while there is no row; nothing is created', async () => {
  const m = await person();
  const admin = await person({ role: 'super_admin' });
  for (const [path, method] of [[`/m/indiemdb-connector/people/${m.handle}`, 'GET'], ['/m/indiemdb-connector/link?kind=person&id=x', 'GET'], ['/m/indiemdb-connector/sign-in/code', 'POST'], ['/m/indiemdb-connector/sign-in/redeem', 'POST']]) {
    const r = await w.call(path, { method, token: admin.token, body: method === 'POST' ? {} : undefined });
    assert.deepEqual([r.status, r.body?.error], [404, 'module_off'], path);
  }
  await setSwitch('indiemdb_connector', false);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${m.handle}`)).status, 404);
  assert.equal((await w.db.prepare('select count(*) as n from indiemdb_connector_signin_codes').first()).n, 0);
  await dropSwitch('indiemdb_connector');
});

test('off when the IndieMDb site switch above it is off', async () => {
  const m = await person();
  await setSwitch('indiemdb_connector', true);
  await setSwitch('app_indiemdb', false);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${m.handle}`)).status, 404);
  await setSwitch('app_indiemdb', true);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${m.handle}`)).status, 200);
});

test('people: only public fields of members open to everyone; private, deleted, trashed, demo and hibernated never', async () => {
  await setSwitch('indiemdb_connector', true);
  const open = await person({ name: 'Open Person' });
  const r = await w.call(`/m/indiemdb-connector/people/${open.handle}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.person).sort(), ['avatar', 'community_url', 'display_name', 'handle', 'id', 'roles', 'title']);
  assert.equal(r.body.person.community_url, `https://community.example.test/members/${open.handle}`);
  assert.ok(!r.text.includes('@example.test'), 'no email');
  const closed = await person({ open: false });
  assert.equal((await w.call(`/m/indiemdb-connector/people/${closed.handle}`)).status, 404);
  const gone = await person();
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, new Date().toISOString()).run();
  assert.equal((await w.call(`/m/indiemdb-connector/people/${gone.handle}`)).status, 404);
  const binned = await person();
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(binned.id, new Date().toISOString()).run();
  assert.equal((await w.call(`/m/indiemdb-connector/people/${binned.handle}`)).status, 404);
  const demo = await person();
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demo.id).run();
  assert.equal((await w.call(`/m/indiemdb-connector/people/${demo.handle}`)).status, 404);
  const asleep = await person();
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(asleep.id, new Date().toISOString()).run();
  await setSwitch('account_hibernation', true);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${asleep.handle}`)).status, 404);
  await setSwitch('account_hibernation', false);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${asleep.handle}`)).status, 200);
});

test('people: a signed-in caller never sees someone either of them blocked', async () => {
  await setSwitch('indiemdb_connector', true);
  const a = await person();
  const b = await person();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(b.id, a.id).run();
  assert.equal((await w.call(`/m/indiemdb-connector/people/${b.handle}`, { token: a.token })).status, 404);
  assert.equal((await w.call(`/m/indiemdb-connector/people/${b.handle}`)).status, 200);
});

test('projects: visible projects only; hidden, trashed and under-review ones never', async () => {
  await setSwitch('indiemdb_connector', true);
  const owner = await person();
  const ok = await project(owner.id);
  const r = await w.call(`/m/indiemdb-connector/projects/${ok}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.project.title, 'Night Bus');
  assert.equal(r.body.project.owner.handle, owner.handle);
  assert.equal((await w.call(`/m/indiemdb-connector/projects/${await project(owner.id, { hidden: true })}`)).status, 404);
  assert.equal((await w.call(`/m/indiemdb-connector/projects/${await project(owner.id, { trashed: true })}`)).status, 404);
  const reported = await project(owner.id);
  await w.db.prepare("insert into project_reports (project_id, reason) values (?1, 'spam')").bind(reported).run();
  assert.equal((await w.call(`/m/indiemdb-connector/projects/${reported}`)).status, 404);
  assert.equal((await w.call('/m/indiemdb-connector/projects/not-an-id')).status, 404);
  const quiet = await person({ open: false });
  const theirs = await project(quiet.id);
  assert.equal((await w.call(`/m/indiemdb-connector/projects/${theirs}`)).body.project.owner, null, 'a private owner isn’t named');
});

test('link: the "View on IndieMDb" address for a public member or project, else null', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  assert.equal((await w.call(`/m/indiemdb-connector/link?kind=person&id=${m.handle}`)).body.url, `${ORIGIN}/people/${m.handle}`);
  const p = await project(m.id);
  assert.equal((await w.call(`/m/indiemdb-connector/link?kind=project&id=${p}`)).body.url, `${ORIGIN}/projects/${p}`);
  const closed = await person({ open: false });
  assert.equal((await w.call(`/m/indiemdb-connector/link?kind=person&id=${closed.handle}`)).body.url, null);
});

test('sign-in: a one-time code, traded once within five minutes, for who the member is; never a session', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person({ name: 'Sign In Person' });
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', body: {} })).status, 401);
  const r = await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body: { state: 'abcdefgh1234' } });
  assert.equal(r.status, 200);
  const back = new URL(r.body.redirect);
  assert.equal(back.origin, ORIGIN);
  assert.equal(back.pathname, '/auth/community/callback');
  assert.equal(back.searchParams.get('state'), 'abcdefgh1234');
  const code = back.searchParams.get('code');
  const stored = await w.db.prepare('select code_hash from indiemdb_connector_signin_codes where profile_id = ?1').bind(m.id).first();
  assert.notEqual(stored.code_hash, code, 'only the hash is stored');
  const got = await w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body: { code } });
  assert.equal(got.status, 200);
  assert.deepEqual(Object.keys(got.body.member).sort(), ['avatar', 'display_name', 'handle', 'id']);
  assert.equal(got.body.member.id, m.id);
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body: { code } })).status, 400, 'used once only');
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body: { state: 'bad state!' } })).status, 400);
});

test('sign-in: an ended code fails, and a deleted account can’t trade its code', async () => {
  await setSwitch('indiemdb_connector', true);
  const m = await person();
  const code = new URL((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: m.token, body: {} })).body.redirect).searchParams.get('code');
  await w.db.prepare('update indiemdb_connector_signin_codes set expires_at = ?2 where profile_id = ?1').bind(m.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body: { code } })).status, 400);
  const d = await person();
  const code2 = new URL((await w.call('/m/indiemdb-connector/sign-in/code', { method: 'POST', token: d.token, body: {} })).body.redirect).searchParams.get('code');
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(d.id, new Date().toISOString()).run();
  assert.equal((await w.call('/m/indiemdb-connector/sign-in/redeem', { method: 'POST', body: { code: code2 } })).status, 403);
});
