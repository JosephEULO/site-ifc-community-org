// Chapter Rooms (switch chapter_rooms; owner, Dec 13, 2026: "every chapter gets its own Room"): a new chapter gets a
// private Room named after it with the same seven features on (Activity, Events, Member list, Discussions, Welcome,
// Casting & Jobs and Room Chat; the other Room features off), its coordinators moderate it, joining or leaving the chapter joins or leaves the Room, archiving keeps the Room and its
// posts. A read-only dry run and an idempotent backfill for chapters without a Room. Made-up chapters only (Testlandia…),
// never a real one, and never the archived NYC chapter.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w, admin, ana, ben, cy;
let n = 0;
const DAY = 86400e3;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'rom' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `rom${n}@example.test`, `Room Person ${n}`, `romp${n}`, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => on === null
  ? w.db.prepare('delete from community_modules where id = ?1').bind(id).run()
  : w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const one = (sql, ...binds) => w.db.prepare(sql).bind(...binds).first();
const draft = (slug, name, over = {}) => ({ slug, name, area: 'Testlandia', description: `The ${name} chapter.`, spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false, ...over });
async function chapter(slug, name, over) {
  const r = await post(admin, '/chapters', draft(slug, name, over));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const roomOf = async (chapterId) => (await one('select space_id from chapters where id = ?1', chapterId)).space_id;
const inRoom = async (space, who) => Boolean(await one('select 1 from space_members where space_id = ?1 and profile_id = ?2', space, who.id));
// The four basics read on and the eight Room features read off while they have no row, so only the three are written.
const STARTS_ON = ['casting_jobs', 'room_chat', 'welcome'];
const switchRows = async (space) => (await w.db.prepare('select module_id, enabled from space_modules where space_id = ?1 order by module_id').bind(space).all())
  .results.map((r) => [r.module_id, r.enabled]);
const moderates = async (space, who) => Boolean(await one('select 1 from space_moderators where space_id = ?1 and profile_id = ?2', space, who.id));
const allow = (chapterId, who) => w.db.prepare('insert into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)').bind(chapterId, who.id, new Date().toISOString(), admin.id).run();

let LAND;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  [ana, ben, cy] = [await person(), await person(), await person()];
  await setModule('chapters', true);
  LAND = await chapter('testlandia', 'Testlandia');
});
after(() => w?.mf.dispose());

test('a new chapter gets its own private Room, named after it, with seven features on and the rest off', async () => {
  const space = await roomOf(LAND);
  assert.ok(space, 'linked');
  const s = await one('select * from spaces where id = ?1', space);
  assert.deepEqual([s.name, s.slug, s.visibility, s.kind, s.trashed_at], ['Testlandia', 'testlandia', 'private', 'group', null]);
  assert.deepEqual(await switchRows(space), STARTS_ON.map((id) => [id, 1]));
  // As the app gets it: the three are on, and nothing says the other five Room features are.
  const shown = (await get(admin, '/spaces')).body.find((x) => x.id === space);
  assert.deepEqual(shown.space_modules.filter((m) => m.enabled).map((m) => m.module_id).sort(), STARTS_ON);
  assert.equal((await one("select count(*) as n from audit_log where summary = 'Created the Room for the Testlandia chapter'")).n, 1);
});

test('a chapter given an existing Space doesn’t get a second one', async () => {
  const space = crypto.randomUUID();
  await w.db.prepare("insert into spaces (id, slug, name, tagline, description, visibility, kind) values (?1, 'testpicked', 'Testpicked Room', 'A test room', 'A test room.', 'members', 'group')").bind(space).run();
  const c = await chapter('testpicked', 'Testpicked', { spaceId: space });
  assert.equal(await roomOf(c), space);
  assert.equal((await one("select count(*) as n from spaces where name = 'Testpicked'")).n, 0);
  assert.deepEqual(await switchRows(space), [], 'the picked Space keeps its own switches');
});

test('coordinators moderate the Room, and stop when they step down', async () => {
  const space = await roomOf(LAND);
  assert.equal((await post(admin, `/chapters/${LAND}/coordinators`, { profileId: cy.id })).status, 200);
  assert.deepEqual([await moderates(space, cy), await inRoom(space, cy)], [true, true]);
  assert.equal((await post(admin, `/chapters/${LAND}/coordinators/${cy.id}/remove`)).status, 200);
  assert.deepEqual([await moderates(space, cy), await inRoom(space, cy)], [false, false]);
  await post(admin, `/chapters/${LAND}/coordinators`, { profileId: cy.id });
});

test('joining the chapter joins its Room; leaving leaves it; a coordinator who leaves keeps moderating', async () => {
  const space = await roomOf(LAND);
  await allow(LAND, ana);
  assert.equal((await post(ana, `/chapters/${LAND}/join`)).body, true);
  assert.equal(await inRoom(space, ana), true);
  assert.equal((await post(ana, `/chapters/${LAND}/leave`)).body, true);
  assert.equal(await inRoom(space, ana), false);
  await allow(LAND, cy);
  await post(cy, `/chapters/${LAND}/join`);
  await post(cy, `/chapters/${LAND}/leave`);
  assert.deepEqual([await inRoom(space, cy), await moderates(space, cy)], [true, true]);
});

test('the Room shows in the Rooms list only to its members, its moderators and the Super Admin', async () => {
  const space = await roomOf(LAND);
  await post(ana, `/chapters/${LAND}/join`);
  const sees = async (who) => (await get(who, '/spaces')).body.some((x) => x.id === space);
  assert.deepEqual([await sees(ana), await sees(cy), await sees(admin), await sees(ben), await sees(null)], [true, true, true, false, false]);
  assert.equal((await post(ben, `/spaces/${space}/join`)).status, 400, 'not joined directly: through the chapter');
});

test('archiving keeps the Room and its posts; restoring keeps the link', async () => {
  const space = await roomOf(LAND);
  const postId = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind, created_at) values (?1, ?2, ?3, 'members', 'Testlandia meetup', 'post', ?4)").bind(postId, ana.id, space, new Date().toISOString()).run();
  assert.equal((await post(admin, `/chapters/${LAND}/archive`)).body, true);
  assert.equal(await roomOf(LAND), space);
  assert.ok(await one('select 1 from spaces where id = ?1 and trashed_at is null', space));
  assert.ok(await one('select 1 from posts where id = ?1', postId));
  assert.equal((await post(admin, `/chapters/${LAND}/restore`)).body, true);
  assert.equal(await roomOf(LAND), space);
});

test('switch off: a new chapter gets no Room, and joining doesn’t change Rooms', async () => {
  await setModule('chapter_rooms', false);
  const c = await chapter('testquiet', 'Testquiet');
  assert.equal(await roomOf(c), null);
  const space = await roomOf(LAND);
  await allow(LAND, ben);
  await post(ben, `/chapters/${LAND}/join`);
  assert.equal(await inRoom(space, ben), false);
  await post(ben, `/chapters/${LAND}/leave`);
  await setModule('chapter_rooms', null);
});

test('dry run: counts only, writes nothing; backfill: makes the missing Rooms once, skips archived chapters', async () => {
  await setModule('chapter_rooms', false);
  const a = await chapter('testnoroom', 'Testnoroom');
  const b = await chapter('testarchivedroom', 'Testarchivedroom');
  await post(admin, `/chapters/${a}/coordinators`, { profileId: cy.id });
  await allow(a, ana);
  await setModule('chapter_rooms', null);
  await post(ana, `/chapters/${a}/join`);
  await post(admin, `/chapters/${b}/archive`);
  assert.equal((await get(ana, '/chapters/rooms/backfill')).status, 403, 'the Super Admin only');
  const spacesBefore = (await one('select count(*) as n from spaces')).n;
  const dry = (await get(admin, '/chapters/rooms/backfill')).body;
  const mine = dry.chapters.find((x) => x.slug === 'testnoroom');
  assert.deepEqual([mine.room_name, mine.moderators, mine.members], ['Testnoroom', 1, 2]);
  assert.ok(!dry.chapters.some((x) => x.slug === 'testarchivedroom'), 'archived chapters are left alone');
  assert.ok(!dry.chapters.some((x) => x.slug === 'testlandia'), 'chapters with a Room are skipped');
  assert.equal((await one('select count(*) as n from spaces')).n, spacesBefore, 'the dry run writes nothing');

  await setModule('chapter_rooms', false);
  assert.equal((await post(admin, '/chapters/rooms/backfill')).status, 400, 'refused while off');
  await setModule('chapter_rooms', null);
  const first = (await post(admin, '/chapters/rooms/backfill')).body;
  assert.equal(first.created, dry.would_create);
  const space = await roomOf(a);
  assert.deepEqual([await moderates(space, cy), await inRoom(space, cy), await inRoom(space, ana)], [true, true, true]);
  assert.deepEqual(await switchRows(space), STARTS_ON.map((id) => [id, 1]), 'the same features as a new chapter’s Room');
  assert.equal(await roomOf(b), null, 'the archived chapter still has none');
  await w.db.prepare("update space_modules set enabled = 0 where space_id = ?1 and module_id = 'room_chat'").bind(space).run();
  assert.deepEqual((await post(admin, '/chapters/rooms/backfill')).body, { created: 0, rooms: [] }, 'a second run does nothing');
  assert.deepEqual(await switchRows(space), [['casting_jobs', 1], ['room_chat', 0], ['welcome', 1]], 'a feature switched off later stays off');
  assert.equal((await get(admin, '/chapters/rooms/backfill')).body.would_create, 0);
});
