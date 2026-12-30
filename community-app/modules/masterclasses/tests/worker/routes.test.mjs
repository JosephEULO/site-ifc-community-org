// masterclasses' routes in the real Worker (Miniflare), with every migration applied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community', name) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, name ?? 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle: 'h' + id.slice(0, 8) };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const event = async (title, days, extra = {}) => {
  const id = crypto.randomUUID();
  const at = new Date(Date.now() + days * 864e5).toISOString();
  await w.db.prepare('insert into events (id, title, kind, starts_at, location, summary, space_id) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, title, 'workshop', at, 'Online', 'A session', extra.space ?? null).run();
  return id;
};
const B = '/m/masterclasses';

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('with no switch row everyone gets module_off; Events off turns it off for members too', async () => {
  const m = await session('member');
  const admin = await session('super_admin');
  assert.equal((await w.call(`${B}/list`, { token: m.token })).body.error, 'module_off');
  assert.equal((await w.call(`${B}/manage/events`, { token: admin.token })).body.error, 'module_off');
  await setSwitch('masterclasses', true);
  assert.equal((await w.call(`${B}/list`, { token: m.token })).status, 200);
  await setSwitch('events', false);
  assert.equal((await w.call(`${B}/list`, { token: m.token })).status, 404);
  await setSwitch('events', true);
});

test('staff make an event a masterclass with a member instructor; members see it; a guest instructor works too; audited', async () => {
  await setSwitch('masterclasses', true);
  const mod = await session('moderator');
  const teacher = await session('member', 'studio', 'Mara Okafor');
  const m = await session('member');
  const soon = await event('Directing actors', 5);
  const bad = await w.call(`${B}/manage/${soon}`, { method: 'PUT', token: mod.token, body: { instructorHandle: 'nobody-here' } });
  assert.deepEqual([bad.status, bad.body.error], [400, 'instructor_not_found']);
  assert.equal((await w.call(`${B}/manage/${soon}`, { method: 'PUT', token: mod.token, body: {} })).body.error, 'instructor_needed');
  assert.equal((await w.call(`${B}/manage/${soon}`, { method: 'PUT', token: mod.token, body: { instructorName: 'X', recordingUrl: 'http://x' } })).body.error, 'bad_recording_url');
  assert.equal((await w.call(`${B}/manage/${soon}`, { method: 'PUT', token: mod.token, body: { instructorHandle: teacher.handle } })).status, 200);
  const list = await w.call(`${B}/list`, { token: m.token });
  const mc = list.body.upcoming.find((x) => x.eventId === soon);
  assert.deepEqual(mc.instructor, { name: 'Mara Okafor', handle: teacher.handle, bio: '' });
  assert.equal(mc.recording, null);
  const guest = await event('Sound on a budget', 6);
  await w.call(`${B}/manage/${guest}`, { method: 'PUT', token: mod.token, body: { instructorName: 'Sam Lee (guest)' } });
  const item = await w.call(`${B}/item/${guest}`, { token: m.token });
  assert.deepEqual([item.body.masterclass.instructor.name, item.body.masterclass.instructor.handle], ['Sam Lee (guest)', null]);
  assert.equal((await w.call(`${B}/manage/${guest}`, { method: 'PUT', token: m.token, body: { instructorName: 'x' } })).status, 403, 'members can’t manage');
  assert.ok((await w.db.prepare("select count(*) as n from audit_log where area = 'masterclasses'").first()).n >= 2);
});

test('a recording shows only after it ends, and a Collective+ one only to Emerging and up', async () => {
  await setSwitch('masterclasses', true);
  const admin = await session('super_admin');
  const community = await session('member', 'community');
  const emerging = await session('member', 'storyteller');
  const done = await event('Color grading', -3);
  const future = await event('Pitching', 3);
  await w.call(`${B}/manage/${done}`, { method: 'PUT', token: admin.token, body: { instructorName: 'Guest', recordingUrl: 'https://vimeo.com/2', plusOnly: true } });
  await w.call(`${B}/manage/${future}`, { method: 'PUT', token: admin.token, body: { instructorName: 'Guest', recordingUrl: 'https://vimeo.com/3' } });
  const c = await w.call(`${B}/list`, { token: community.token });
  const cPast = c.body.past.find((x) => x.eventId === done);
  assert.deepEqual([cPast.recording, cPast.recordingLocked, cPast.plusOnly], [null, true, true]);
  assert.equal(c.body.upcoming.find((x) => x.eventId === future).recording, null, 'not before it ends');
  const e = await w.call(`${B}/list`, { token: emerging.token });
  assert.equal(e.body.past.find((x) => x.eventId === done).recording, 'https://vimeo.com/2');
});

test('a hidden or blocking instructor is not shown as a member; Room events and removed ones are never listed', async () => {
  await setSwitch('masterclasses', true);
  const admin = await session('super_admin');
  const teacher = await session('member', 'studio', 'Hidden Teacher');
  const viewer = await session('member');
  const ev = await event('Writing dialogue', 4);
  await w.call(`${B}/manage/${ev}`, { method: 'PUT', token: admin.token, body: { instructorHandle: teacher.handle, instructorName: 'A guest name' } });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(teacher.id, viewer.id).run();
  const blocked = (await w.call(`${B}/item/${ev}`, { token: viewer.token })).body.masterclass.instructor;
  assert.deepEqual([blocked.name, blocked.handle], ['A guest name', null]);
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(teacher.id, new Date().toISOString()).run();
  const admin2 = await session('member');
  assert.equal((await w.call(`${B}/item/${ev}`, { token: admin2.token })).body.masterclass.instructor.handle, null);

  const room = await w.db.prepare("insert into spaces (id, name, slug, visibility) values ('sp-1', 'Room', 'room-1', 'private') returning id").first();
  const inRoom = await event('Room session', 2, { space: room.id });
  await w.call(`${B}/manage/${inRoom}`, { method: 'PUT', token: admin.token, body: { instructorName: 'Guest' } });
  assert.equal((await w.call(`${B}/item/${inRoom}`, { token: viewer.token })).status, 404);
  await w.db.prepare('update events set trashed_at = ?2 where id = ?1').bind(ev, new Date().toISOString()).run();
  assert.equal((await w.call(`${B}/item/${ev}`, { token: viewer.token })).status, 404);
  assert.equal((await w.call(`${B}/manage/${ev}`, { method: 'DELETE', token: admin.token })).status, 200, 'staff can still clear it');
});

test('a Challenge’s kickoff event is listed only while Challenges is on; the owner’s Events level is respected', async () => {
  await setSwitch('masterclasses', true);
  const admin = await session('super_admin');
  const m = await session('member', 'community');
  const kick = await event('Challenge kickoff', 2);
  await w.call(`${B}/manage/${kick}`, { method: 'PUT', token: admin.token, body: { instructorName: 'Guest' } });
  const at = new Date().toISOString();
  await w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, kickoff_event_id)
    values ('ch-1', 'ch-1', 'Micro-short', 'short', 'x', ?1, ?1, ?1, ?1, ?2)`).bind(at, kick).run();
  await setSwitch('challenges', false);
  assert.equal((await w.call(`${B}/item/${kick}`, { token: m.token })).status, 404);
  await setSwitch('challenges', true);
  assert.equal((await w.call(`${B}/item/${kick}`, { token: m.token })).status, 200);
  await w.db.prepare("insert into module_access (module_id, rule) values ('events', ?1) on conflict (module_id) do update set rule = excluded.rule")
    .bind(JSON.stringify({ kind: 'min', tier: 'studio', below: 'locked' })).run();
  assert.deepEqual((await w.call(`${B}/list`, { token: m.token })).body, { upcoming: [], past: [] });
  await w.db.prepare("delete from module_access where module_id = 'events'").run();
});
