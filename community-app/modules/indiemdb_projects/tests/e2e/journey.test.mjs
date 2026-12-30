// indiemdb_projects end to end over HTTP: from switched off to a page IndieMDb can show. (No browser runner here; tests/ui covers the screen.)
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

test('a Creator publishes a project, a crew member agrees, IndieMDb names them', async () => {
  const owner = await person({ tier: 'filmmaker' });
  const crew = await person({ name: 'Journey Crew' });
  const pid = await project(owner.id, 'Journey Film');
  await join(pid, crew.id, 'Gaffer');
  for (const s of ['indiemdb_connector', 'indiemdb_projects']) await setSwitch(s, true);
  assert.equal((await w.call(`/m/indiemdb-projects/projects/${pid}/publish`, { method: 'POST', token: owner.token, body: { published: true } })).status, 200);
  const asked = (await w.call('/m/indiemdb-projects/mine', { token: crew.token })).body.credited;
  assert.deepEqual(asked.map((c) => [c.title, c.answer, c.published]), [['Journey Film', null, true]]);
  await w.call(`/m/indiemdb-projects/projects/${pid}/credit`, { method: 'POST', token: crew.token, body: { answer: 'yes' } });
  const page = (await w.call(`/m/indiemdb-projects/projects/${pid}`)).body.project;
  assert.deepEqual(page.credits.map((c) => c.name), ['Journey Crew']);
  await setSwitch('indiemdb_projects', false);
  assert.equal((await w.call(`/m/indiemdb-projects/projects/${pid}`)).status, 404);
  assert.ok(await w.db.prepare('select 1 from indiemdb_projects_published where project_id = ?1').bind(pid).first(), 'turning it off keeps the data');
});
