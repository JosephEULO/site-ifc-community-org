// indiemdb_projects's routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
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

const PAGE = (id) => `/m/indiemdb-projects/projects/${id}`;
const pub = (t, id, published) => w.call(`${PAGE(id)}/publish`, { method: 'POST', token: t, body: { published } });
const answer = (t, id, a) => w.call(`${PAGE(id)}/credit`, { method: 'POST', token: t, body: { answer: a } });
const allOn = async () => { for (const s of ['indiemdb_connector', 'indiemdb_projects']) await setSwitch(s, true); };

test('off: 404 module_off while the switch or the connector above it is off', async () => {
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner.id);
  assert.equal((await w.call(PAGE(pid))).status, 404);
  assert.equal((await pub(owner.token, pid, true)).status, 404);
  await setSwitch('indiemdb_projects', true);
  await setSwitch('indiemdb_connector', false);
  assert.equal((await w.call(PAGE(pid))).body.error, 'module_off');
});

test('only published projects appear; only the owner publishes; Creator and Studio only', async () => {
  await allOn();
  const owner = await person({ tier: 'filmmaker', name: 'Owner Person' });
  const pid = await project(owner.id);
  assert.equal((await w.call(PAGE(pid))).status, 404, 'not published yet');
  const stranger = await person({ tier: 'filmmaker' });
  assert.equal((await pub(stranger.token, pid, true)).status, 403);
  const talent = await person({ tier: 'talent' });
  const tp = await project(talent.id);
  assert.equal((await pub(talent.token, tp, true)).status, 403, 'Talent can’t publish projects');
  assert.equal((await w.call('/m/indiemdb-projects/mine', { token: talent.token })).body.access, 'view');
  assert.equal((await pub(owner.token, pid, true)).status, 200);
  const r = await w.call(PAGE(pid));
  assert.equal(r.status, 200);
  assert.equal(r.body.project.title, 'Night Bus');
  assert.equal(r.body.project.owner.handle, owner.handle);
  assert.deepEqual(r.body.project.credits, []);
  await pub(owner.token, pid, false);
  assert.equal((await w.call(PAGE(pid))).status, 404);
});

test('team members who said no, or haven’t answered, are not named; a yes names them', async () => {
  await allOn();
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner.id);
  const yes = await person({ name: 'Yes Person' });
  const no = await person({ name: 'No Person' });
  const quiet = await person({ name: 'Quiet Person' });
  const shy = await person({ name: 'Shy Person', open: false });
  for (const [p, role] of [[yes, 'Gaffer'], [no, 'Editor'], [quiet, 'Sound'], [shy, 'Colorist']]) await join(pid, p.id, role);
  await pub(owner.token, pid, true);
  assert.equal((await answer(yes.token, pid, 'yes')).status, 200);
  assert.equal((await answer(no.token, pid, 'no')).status, 200);
  assert.equal((await answer(shy.token, pid, 'yes')).status, 200);
  const outsider = await person();
  assert.equal((await answer(outsider.token, pid, 'yes')).status, 403);
  const credits = (await w.call(PAGE(pid))).body.project.credits;
  assert.deepEqual(credits.map((c) => [c.name, c.role]), [['Yes Person', 'Gaffer'], ['Shy Person', 'Colorist']]);
  assert.equal(credits.find((c) => c.name === 'Yes Person').handle, yes.handle);
  assert.equal(credits.find((c) => c.name === 'Yes Person').url, null, 'no link until they publish their own IndieMDb page');
  await setSwitch('indiemdb_profile', true);
  await w.db.prepare("insert into indiemdb_profile_publish (profile_id, published) values (?1, 1)").bind(yes.id).run();
  assert.equal((await w.call(PAGE(pid))).body.project.credits.find((c) => c.name === 'Yes Person').url, `${ORIGIN}/people/${yes.handle}`);
  await setSwitch('indiemdb_profile', false);
  assert.equal(credits.find((c) => c.name === 'Shy Person').handle, null, 'a private profile is named but not linked');
  await answer(yes.token, pid, 'no');
  assert.deepEqual((await w.call(PAGE(pid))).body.project.credits.map((c) => c.name), ['Shy Person']);
  const mine = (await w.call('/m/indiemdb-projects/mine', { token: owner.token })).body.owned[0];
  assert.deepEqual(mine.team.map((t) => [t.name, t.answer]).sort(), [['No Person', 'no'], ['Quiet Person', null], ['Shy Person', 'yes'], ['Yes Person', 'no']]);
});

test('deleted, hibernated and blocked people are never named; hidden projects and lapsed owners disappear', async () => {
  await allOn();
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner.id);
  const a = await person({ name: 'Gone Person' });
  const b = await person({ name: 'Asleep Person' });
  await join(pid, a.id, 'Grip'); await join(pid, b.id, 'Grip');
  await answer(a.token, pid, 'yes'); await answer(b.token, pid, 'yes');
  await pub(owner.token, pid, true);
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(a.id, new Date().toISOString()).run();
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(b.id, new Date().toISOString()).run();
  await setSwitch('account_hibernation', true);
  assert.deepEqual((await w.call(PAGE(pid))).body.project.credits, []);
  await setSwitch('account_hibernation', false);
  const viewer = await person();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(b.id, viewer.id).run();
  assert.deepEqual((await w.call(PAGE(pid), { token: viewer.token })).body.project.credits, []);
  await w.db.prepare('update projects set hidden_at = ?2 where id = ?1').bind(pid, new Date().toISOString()).run();
  assert.equal((await w.call(PAGE(pid))).status, 404);
  await w.db.prepare('update projects set hidden_at = null where id = ?1').bind(pid).run();
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(owner.id).run();
  assert.equal((await w.call(PAGE(pid))).status, 404, 'the owner’s level no longer includes it');
});

test('a member’s published projects; the team can take a project down, audited', async () => {
  await allOn();
  const owner = await person({ tier: 'studio' });
  const pid = await project(owner.id, 'Paper Moons');
  const crew = await person();
  await join(pid, crew.id, 'Gaffer');
  await pub(owner.token, pid, true);
  assert.deepEqual((await w.call(`/m/indiemdb-projects/people/${crew.handle}`)).body.projects, []);
  await answer(crew.token, pid, 'yes');
  assert.deepEqual((await w.call(`/m/indiemdb-projects/people/${crew.handle}`)).body.projects, [{ id: pid, title: 'Paper Moons', role: 'Gaffer' }]);
  assert.deepEqual((await w.call(`/m/indiemdb-projects/people/${owner.handle}`)).body.projects, [{ id: pid, title: 'Paper Moons', role: 'owner' }]);
  const mod = await person({ role: 'moderator' });
  assert.equal((await pub(mod.token, pid, true)).status, 403, 'the team can’t publish for the owner');
  assert.equal((await pub(mod.token, pid, false)).status, 200);
  assert.equal((await w.call(PAGE(pid))).status, 404);
  assert.ok(await w.db.prepare("select 1 from audit_log where area = 'indiemdb' and target_id = ?1").bind(pid).first());
});

test('a project in a private or by-application Room can’t be published or shown; the Projects switch off hides them all', async () => {
  await allOn();
  const owner = await person({ tier: 'filmmaker' });
  const pid = await project(owner.id);
  await pub(owner.token, pid, true);
  assert.equal((await w.call(PAGE(pid))).status, 200);
  assert.equal((await w.call(`/m/indiemdb-projects/link/${pid}`)).body.url, `${ORIGIN}/projects/${pid}`);
  const room = crypto.randomUUID();
  await w.db.prepare("insert into spaces (id, slug, name, visibility) values (?1, ?2, 'Test Room', 'private')").bind(room, 'r' + room.slice(0, 8)).run();
  await w.db.prepare('update projects set space_id = ?2 where id = ?1').bind(pid, room).run();
  assert.equal((await w.call(PAGE(pid))).status, 404);
  assert.equal((await w.call(`/m/indiemdb-projects/link/${pid}`)).body.url, null);
  await pub(owner.token, pid, false);
  assert.equal((await pub(owner.token, pid, true)).status, 409);
  assert.equal((await w.call('/m/indiemdb-projects/mine', { token: owner.token })).body.owned.find((p) => p.id === pid).allowed, false);
  await w.db.prepare("update spaces set visibility = 'public' where id = ?1").bind(room).run();
  assert.equal((await pub(owner.token, pid, true)).status, 200);
  await setSwitch('projects', false);
  assert.equal((await w.call(PAGE(pid))).status, 404);
  await setSwitch('projects', true);
});

test('the IndieMDb site switch off stops everything below it: the page, publishing, answering and IndieMDb’s reads', async () => {
  await allOn();
  const owner = await person({ tier: 'filmmaker' });
  const crew = await person();
  const pid = await project(owner.id);
  await join(pid, crew.id, 'Gaffer');
  await pub(owner.token, pid, true);
  await setSwitch('app_indiemdb', false);
  for (const r of [await w.call('/m/indiemdb-projects/mine', { token: owner.token }), await pub(owner.token, pid, false), await answer(crew.token, pid, 'yes'),
    await w.call(PAGE(pid)), await w.call(`/m/indiemdb-projects/link/${pid}`), await w.call(`/m/indiemdb-projects/people/${owner.handle}`)]) {
    assert.equal(r.body.error, 'module_off');
  }
  await setSwitch('app_indiemdb', true);
  assert.equal((await w.call(PAGE(pid))).status, 200);
});
