// Room features (Joey, Nov 29, 2026: "Can you do all of this"): 8 per-Room switches, off until switched on, the Pinned
// Welcome and job departments set by the Room's moderators, Rough Cuts by the Room's members, the members' showcase, and
// the Room Chat (migrations/0025_room_features.sql, src/modules/roomFeatures.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const OPEN = '33333333-3333-4333-8333-000000000001';
const CLUB = '33333333-3333-4333-8333-000000000002';

async function person({ name = 'Test Person', handle, role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'r'.repeat(40);
  handle ??= 'rf' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const turn = (who, space, module, on) => post(who, `/admin/spaces/${space}/modules/${module}`, { on });

let admin; let host; let ana; let ben; let outsider;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'editors', 'Editors Room', 'public', 'group', '2026-01-02')").bind(OPEN),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'club', 'Night Shoot Club', 'private', 'group', '2026-01-03')").bind(CLUB),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadm', role: 'super_admin' });
  host = await person({ name: 'Hana Host', handle: 'hanah' });
  ana = await person({ name: 'Ana Reyes', handle: 'anar' });
  ben = await person({ name: 'Ben Ito', handle: 'beni' });
  outsider = await person({ name: 'Oli Out', handle: 'oliout' });
  await w.db.batch([
    ...[host, ana, ben].map((p) => w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(OPEN, p.id)),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(CLUB, host.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(OPEN, host.id),
  ]);
});
after(() => w?.mf.dispose());

test('every Room feature starts off, and only the Super Admin can switch one on', async () => {
  for (const f of ['welcome', 'resources', 'rough_cuts', 'challenges', 'casting_jobs', 'live', 'room_chat', 'showcase']) {
    assert.equal((await turn(ana, OPEN, f, true)).status >= 400, true, `${f} refused for a member`);
    assert.equal((await turn(admin, OPEN, f, true)).status, 200, `${f} switched on by the Super Admin`);
    assert.equal((await turn(admin, OPEN, f, false)).status, 200);
  }
  assert.equal((await turn(admin, OPEN, 'not_a_feature', true)).status >= 400, true);
  // Off by default: no row reads as off, so the Room Chat isn't there yet.
  assert.equal((await get(ana, `/spaces/${OPEN}/chat`)).body, null);
});

test('the Pinned Welcome: the Room moderator and the team can set it, members cannot, and it comes with the Room', async () => {
  // Switched off, nobody can write one (code check L2).
  assert.equal((await post(host, `/spaces/${OPEN}/welcome`, { text: 'Hello' })).status, 400);
  await turn(admin, OPEN, 'welcome', true);
  assert.equal((await post(ana, `/spaces/${OPEN}/welcome`, { text: 'Hello' })).status, 400);
  const saved = await post(host, `/spaces/${OPEN}/welcome`, { text: '  Welcome to the **Editors Room**. Be kind.  ' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.welcome_body, 'Welcome to the **Editors Room**. Be kind.');
  const room = (await get(ana, '/spaces/by-slug/editors')).body;
  assert.equal((room.space ?? room).welcome_body, 'Welcome to the **Editors Room**. Be kind.');
  assert.equal((await post(host, `/spaces/${OPEN}/welcome`, { text: 'x'.repeat(1600) })).status, 400);
  assert.equal((await post(admin, `/spaces/${OPEN}/welcome`, { text: '   ' })).body.welcome_body, null);
  // The moderator of one Room can't edit another.
  assert.equal((await post(host, `/spaces/${CLUB}/welcome`, { text: 'Hi' })).status, 400);
});

test('job departments: cleaned, at most 20, moderators and the team only', async () => {
  assert.equal((await post(host, `/spaces/${OPEN}/job-departments`, { departments: ['Editorial'] })).status, 400);
  await turn(admin, OPEN, 'casting_jobs', true);
  assert.equal((await post(ben, `/spaces/${OPEN}/job-departments`, { departments: ['Editorial'] })).status, 400);
  const r = await post(host, `/spaces/${OPEN}/job-departments`, { departments: [' Editorial ', 'Post', 'Editorial', '', 'Cast'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.job_departments, ['Editorial', 'Post', 'Cast']);
  const row = await w.db.prepare('select job_departments from spaces where id = ?1').bind(OPEN).first();
  assert.deepEqual(JSON.parse(row.job_departments), ['Editorial', 'Post', 'Cast']);
  assert.equal((await post(host, `/spaces/${OPEN}/job-departments`, { departments: Array.from({ length: 21 }, (_, i) => 'D' + i) })).status, 400);
  assert.equal((await post(host, `/spaces/${OPEN}/job-departments`, { departments: [] })).body.job_departments.length, 0);
});

test('Room Chat: members post and read, outsiders and visitors get nothing, the moderator hides, and the Lounge never sees it', async () => {
  await turn(admin, OPEN, 'room_chat', true);
  assert.equal((await get(outsider, `/spaces/${OPEN}/chat`)).body, null);
  assert.equal((await post(outsider, `/spaces/${OPEN}/chat`, { body: 'let me in' })).status, 400);
  const id = (await post(ana, `/spaces/${OPEN}/chat`, { body: 'Anyone cutting on Resolve 20?' })).body;
  assert.equal(typeof id, 'string');
  assert.equal((await post(ana, `/spaces/${OPEN}/chat`, { body: '   ' })).status, 400);
  assert.equal((await post(ana, `/spaces/${OPEN}/chat`, { body: 'x'.repeat(1001) })).status, 400);
  const seen = (await get(ben, `/spaces/${OPEN}/chat`)).body;
  assert.equal(seen.can_post, true);
  assert.equal(seen.can_hide, false);
  assert.deepEqual(seen.messages.map((m) => [m.body, m.author.handle]), [['Anyone cutting on Resolve 20?', 'anar']]);
  // Ben can't hide; the Room's moderator can, and then members no longer see it but the moderator still does.
  assert.equal((await post(ben, `/spaces/${OPEN}/chat/${id}/hide`, { hidden: true })).status, 400);
  assert.equal((await post(host, `/spaces/${OPEN}/chat/${id}/hide`, { hidden: true })).status, 200);
  assert.equal((await get(ben, `/spaces/${OPEN}/chat`)).body.messages.length, 0);
  assert.equal((await get(host, `/spaces/${OPEN}/chat`)).body.messages[0].hidden_at !== null, true);
  // The team can read a Room's chat to look after it, but posting is for members.
  const team = (await get(admin, `/spaces/${OPEN}/chat`)).body;
  assert.equal(team.can_hide, true);
  assert.equal(team.can_post, false);
  // The Lounge chat is a separate table, so Room messages never show up there.
  const lounge = await w.db.prepare('select count(*) as n from lounge_messages').first();
  assert.equal(lounge.n, 0);
  // Switched off again: gone for everyone.
  await turn(admin, OPEN, 'room_chat', false);
  assert.equal((await get(ana, `/spaces/${OPEN}/chat`)).body, null);
});

test('Room Chat: 10 messages a minute at most', async () => {
  await turn(admin, OPEN, 'room_chat', true);
  for (let i = 0; i < 10; i++) assert.equal((await post(ben, `/spaces/${OPEN}/chat`, { body: 'message ' + i })).status, 200);
  assert.equal((await post(ben, `/spaces/${OPEN}/chat`, { body: 'one more' })).status, 400);
  await turn(admin, OPEN, 'room_chat', false);
});

test('Rough Cuts: listed rough cuts by the Room’s members only, while the switch is on', async () => {
  const film = (owner, title, status = 'listed') => w.db.prepare(`insert into films (id, kind, owner_id, title, logline, video_url, consent_rights, consent_people, status, listed_at)
    values (?1, 'rough_cut', ?2, ?3, 'A logline long enough', 'https://youtu.be/dQw4w9WgXcQ', 1, 1, ?4, ?5)`).bind(crypto.randomUUID(), owner.id, title, status, status === 'listed' ? new Date().toISOString() : null);
  await w.db.batch([film(ana, 'Ana cut'), film(outsider, 'Outsider cut'), film(ben, 'Ben pending', 'pending')]);
  assert.deepEqual((await get(ben, `/spaces/${OPEN}/rough-cuts`)).body, []);
  await turn(admin, OPEN, 'rough_cuts', true);
  const titles = (await get(ben, `/spaces/${OPEN}/rough-cuts`)).body.map((f) => f.title);
  assert.deepEqual(titles, ['Ana cut']);
  // Visitors see what the Rough Cuts page would show them: nothing.
  assert.deepEqual((await get(null, `/spaces/${OPEN}/rough-cuts`)).body, []);
  await turn(admin, OPEN, 'rough_cuts', false);
});

test('Showcase: members with a portfolio, signed-in readers, private Rooms only for their members', async () => {
  await w.db.prepare('update profiles set portfolio = ?2 where id = ?1').bind(ana.id, JSON.stringify({ editor_reels: [{ id: 'r1', values: { title: 'Ana reel', url: 'https://vimeo.com/123456' } }] })).run();
  await w.db.prepare('update profiles set portfolio = ?2 where id = ?1').bind(host.id, JSON.stringify({ editor_reels: [{ id: 'r2', values: { title: 'Hana reel' } }] })).run();
  assert.deepEqual((await get(ben, `/spaces/${OPEN}/showcase`)).body, []);
  await turn(admin, OPEN, 'showcase', true);
  const shown = (await get(ben, `/spaces/${OPEN}/showcase`)).body;
  assert.deepEqual(shown.map((p) => p.handle).sort(), ['anar', 'hanah']);
  assert.equal(shown.find((p) => p.handle === 'anar').portfolio.editor_reels[0].values.title, 'Ana reel');
  assert.deepEqual((await get(null, `/spaces/${OPEN}/showcase`)).body, []);
  await turn(admin, CLUB, 'showcase', true);
  assert.deepEqual((await get(outsider, `/spaces/${CLUB}/showcase`)).body, []);
  assert.deepEqual((await get(host, `/spaces/${CLUB}/showcase`)).body.map((p) => p.handle), ['hanah']);
});

test('Challenges: the team can put a challenge in a Room, and the list says which Room', async () => {
  const at = (d) => new Date(Date.now() + d * 86400e3).toISOString();
  const base = { title: 'One Light Only', kind: 'weekly', summary: 'Light a scene with a single source.', kickoffAt: at(1), productionEndsAt: at(5), deadlineAt: at(6) };
  const id = (await post(admin, '/challenges', { ...base, spaceId: OPEN })).body;
  assert.equal(typeof id, 'string');
  const list = (await get(ana, '/challenges')).body;
  assert.equal(list.find((c) => c.id === id).space_id, OPEN);
  // Saving without the field keeps the Room; an empty one clears it; a made-up Room is refused.
  await post(admin, `/challenges/${id}/save`, base);
  assert.equal((await get(ana, '/challenges')).body.find((c) => c.id === id).space_id, OPEN);
  assert.equal((await post(admin, `/challenges/${id}/save`, { ...base, spaceId: crypto.randomUUID() })).status, 400);
  await post(admin, `/challenges/${id}/save`, { ...base, spaceId: '' });
  assert.equal((await get(ana, '/challenges')).body.find((c) => c.id === id).space_id, null);
});

test('Resources: the team can file a resource under a Room, change it, and members of a private Room alone see it there', async () => {
  await w.db.prepare("insert or ignore into resource_categories (id, label, sort_order) values ('room-guides', 'Room guides', 3)").run();
  const cat = 'room-guides';
  const base = { title: 'Lens chart', description: 'Primes compared', category_id: cat, min_tier: null, link_url: 'https://example.test/lens', file_name: 'Lens chart', note: '' };
  const made = await post(admin, '/resources', { ...base, space_id: OPEN });
  assert.equal(made.status, 200);
  assert.equal(made.body.space_id, OPEN);
  assert.equal((await get(ana, '/resources')).body.find((r) => r.id === made.body.id).space_id, OPEN);
  assert.equal((await post(admin, '/resources', { ...base, space_id: crypto.randomUUID() })).status, 400);
  // Edited without the field: the Room stays. Moved to the private Room: only its members see it.
  await post(admin, `/resources/${made.body.id}/edit`, { title: 'Lens chart', description: 'Primes compared', category_id: cat, min_tier: null });
  assert.equal((await get(ana, '/resources')).body.find((r) => r.id === made.body.id).space_id, OPEN);
  await post(admin, `/resources/${made.body.id}/edit`, { title: 'Lens chart', description: 'Primes compared', category_id: cat, min_tier: null, space_id: CLUB });
  assert.equal((await get(ana, '/resources')).body.some((r) => r.id === made.body.id), false);
  assert.equal((await get(host, '/resources')).body.find((r) => r.id === made.body.id).space_id, CLUB);
});
