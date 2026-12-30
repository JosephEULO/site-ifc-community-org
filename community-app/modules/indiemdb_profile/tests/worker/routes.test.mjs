// indiemdb_profile's routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const ORIGIN = 'https://indiemdb.example.test';
const person = async ({ role = 'member', tier = 'community', open = true, name = 'Test Person', portfolio = null } = {}) => {
  const id = crypto.randomUUID();
  const handle = 'p' + id.slice(0, 8);
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, portfolio) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, `${handle}@example.test`, name, handle, role, tier, JSON.stringify(portfolio ?? {})).run();
  await w.db.prepare(`insert into account_settings (profile_id, profile_visible_to) values (?1, ?2)
    on conflict (profile_id) do update set profile_visible_to = excluded.profile_visible_to`).bind(id, open ? 'everyone' : 'members').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, handle, token };
};
const project = async (ownerId, title = 'Night Bus') => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id) values (?1, ?2, 'project', 'Development', 'A short film.', ?3)").bind(id, title, ownerId).run();
  await w.db.prepare("insert into project_members (project_id, profile_id, role) values (?1, ?2, 'Director')").bind(id, ownerId).run();
  return id;
};
const join = (projectId, profileId, role) => w.db.prepare('insert into project_members (project_id, profile_id, role) values (?1, ?2, ?3)').bind(projectId, profileId, role).run();
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const PORTFOLIO = {
  'acting-credits': [{ id: 'a1', values: { title: 'Night Bus', role: 'Mara', year: '2026', note: 'dir. Test Director' } }],
  filmography: [{ id: 'f1', values: { title: 'Paper Moons', role: 'Lead', year: '2025' } }],
  headshots: [{ id: 'h1', values: { media: 'https://img.example.test/headshot.jpg', caption: 'Photo: Test' } }],
  'acting-reel': [{ id: 'r1', values: { video: 'https://www.youtube.com/watch?v=abc123', title: 'Drama reel', length: '1:30' } }, { id: 'r2', values: { video: 'media/uploaded.mp4', title: 'Upload' } }],
};
const start = async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', INDIEMDB_ORIGIN: ORIGIN } }); };

before(start);
after(() => w?.mf.dispose());

const P = (h) => `/m/indiemdb-profile/people/${h}`;
const save = (t, body) => w.call('/m/indiemdb-profile/me', { method: 'POST', token: t, body });

test('off: 404 module_off for everyone while the switch, or the connector above it, is off', async () => {
  const m = await person({ tier: 'talent', portfolio: PORTFOLIO });
  assert.equal((await w.call(P(m.handle))).status, 404);
  assert.equal((await w.call('/m/indiemdb-profile/me', { token: m.token })).status, 404);
  await setSwitch('indiemdb_profile', true);
  assert.equal((await w.call('/m/indiemdb-profile/me', { token: m.token })).status, 404, 'connector has no row');
  await setSwitch('indiemdb_connector', false);
  assert.equal((await w.call(P(m.handle))).body.error, 'module_off');
  await setSwitch('indiemdb_connector', true);
  assert.equal((await w.call(P(m.handle))).status, 404, 'on, but not published');
});

test('nothing is published until the member opts in; unpublishing takes it off at once', async () => {
  await setSwitch('indiemdb_connector', true); await setSwitch('indiemdb_profile', true);
  const m = await person({ tier: 'talent', portfolio: PORTFOLIO });
  const mine = await w.call('/m/indiemdb-profile/me', { token: m.token });
  assert.deepEqual([mine.status, mine.body.published, mine.body.access], [200, false, 'full']);
  assert.equal(mine.body.preview.credits.length, 2);
  assert.equal((await w.call(P(m.handle))).status, 404);
  assert.equal((await save(m.token, { published: true })).body.published, true);
  const r = await w.call(P(m.handle));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.profile.credits.map((c) => [c.title, c.role, c.year]), [['Night Bus', 'Mara', 2026], ['Paper Moons', 'Lead', 2025]]);
  assert.deepEqual(r.body.profile.headshots, [{ picture: 'https://img.example.test/headshot.jpg', caption: 'Photo: Test' }]);
  assert.deepEqual(r.body.profile.reels.map((x) => x.title), ['Drama reel'], 'an uploaded file stays on the community');
  assert.ok(!r.text.includes('@example.test'), 'no email');
  await save(m.token, { show_headshots: false, show_reels: false });
  const lean = await w.call(P(m.handle));
  assert.deepEqual([lean.body.profile.headshots, lean.body.profile.reels], [[], []]);
  assert.equal((await w.call(`/m/indiemdb-profile/link/${m.handle}`)).body.url, `${ORIGIN}/people/${m.handle}`);
  await save(m.token, { published: false });
  assert.equal((await w.call(P(m.handle))).status, 404);
  assert.equal((await w.call(`/m/indiemdb-profile/link/${m.handle}`)).body.url, null);
});

test('level: Community and Emerging get a preview only and can’t publish; Creator and Studio can; unpublishing always works', async () => {
  await setSwitch('indiemdb_connector', true); await setSwitch('indiemdb_profile', true);
  const free = await person({ tier: 'community', portfolio: PORTFOLIO });
  assert.equal((await w.call('/m/indiemdb-profile/me', { token: free.token })).body.access, 'view');
  assert.equal((await save(free.token, { published: true })).status, 403);
  for (const tier of ['filmmaker', 'studio']) {
    const m = await person({ tier, portfolio: PORTFOLIO });
    assert.equal((await save(m.token, { published: true })).status, 200, tier);
  }
  const was = await person({ tier: 'talent', portfolio: PORTFOLIO });
  await save(was.token, { published: true });
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(was.id).run();
  assert.equal((await w.call(P(was.handle))).status, 404, 'no longer shown once the level is gone');
  assert.equal((await save(was.token, { published: false })).status, 200);
});

test('private, deleted, hibernated and blocked members never appear, even when published', async () => {
  await setSwitch('indiemdb_connector', true); await setSwitch('indiemdb_profile', true);
  const m = await person({ tier: 'talent', portfolio: PORTFOLIO });
  await save(m.token, { published: true });
  await w.db.prepare("update account_settings set profile_visible_to = 'members' where profile_id = ?1").bind(m.id).run();
  assert.equal((await w.call(P(m.handle))).status, 404);
  await w.db.prepare("update account_settings set profile_visible_to = 'everyone' where profile_id = ?1").bind(m.id).run();
  const viewer = await person();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(viewer.id, m.id).run();
  assert.equal((await w.call(P(m.handle), { token: viewer.token })).status, 404);
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(m.id, new Date().toISOString()).run();
  await setSwitch('account_hibernation', true);
  assert.equal((await w.call(P(m.handle))).status, 404);
  await setSwitch('account_hibernation', false);
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(m.id, new Date().toISOString()).run();
  assert.equal((await w.call(P(m.handle))).status, 404);
});

test('credits link to a published IndieMDb project page that names the member', async () => {
  for (const s of ['indiemdb_connector', 'indiemdb_profile', 'indiemdb_projects']) await setSwitch(s, true);
  const owner = await person({ tier: 'filmmaker' });
  const actor = await person({ tier: 'talent', portfolio: PORTFOLIO });
  const pid = await project(owner.id, 'Night Bus');
  await join(pid, actor.id, 'Mara');
  await w.db.prepare("insert into indiemdb_projects_published (project_id, published, published_at) values (?1, 1, ?2)").bind(pid, new Date().toISOString()).run();
  await save(actor.token, { published: true });
  let c = (await w.call(P(actor.handle))).body.profile.credits.find((x) => x.title === 'Night Bus');
  assert.equal(c.project_url, null, 'not linked before they agree');
  await w.db.prepare("insert into indiemdb_projects_credits (project_id, profile_id, answer) values (?1, ?2, 'yes')").bind(pid, actor.id).run();
  c = (await w.call(P(actor.handle))).body.profile.credits.find((x) => x.title === 'Night Bus');
  assert.equal(c.project_url, `${ORIGIN}/projects/${pid}`);
});

test('the team can take a member’s credits off IndieMDb, and it’s in the Audit log', async () => {
  await setSwitch('indiemdb_connector', true); await setSwitch('indiemdb_profile', true);
  const m = await person({ tier: 'talent', portfolio: PORTFOLIO });
  await save(m.token, { published: true });
  const other = await person();
  assert.equal((await w.call(`${P(m.handle)}/unpublish`, { method: 'POST', token: other.token, body: {} })).status, 403);
  const mod = await person({ role: 'moderator' });
  assert.equal((await w.call(`${P(m.handle)}/unpublish`, { method: 'POST', token: mod.token, body: {} })).status, 200);
  assert.equal((await w.call(P(m.handle))).status, 404);
  const line = await w.db.prepare("select summary from audit_log where area = 'indiemdb' and target_id = ?1").bind(m.id).first();
  assert.match(line.summary, /off IndieMDb/);
});

test('the IndieMDb site switch off stops everything below it: own page, publishing and IndieMDb’s reads', async () => {
  await setSwitch('indiemdb_connector', true); await setSwitch('indiemdb_profile', true);
  const m = await person({ tier: 'talent', portfolio: PORTFOLIO });
  await save(m.token, { published: true });
  await setSwitch('app_indiemdb', false);
  assert.equal((await w.call('/m/indiemdb-profile/me', { token: m.token })).body.error, 'module_off');
  assert.equal((await save(m.token, { published: false })).body.error, 'module_off');
  assert.equal((await w.call(P(m.handle))).body.error, 'module_off');
  assert.equal((await w.call(`/m/indiemdb-profile/link/${m.handle}`)).body.error, 'module_off');
  await setSwitch('app_indiemdb', true);
  assert.equal((await w.call(P(m.handle))).status, 200);
});
