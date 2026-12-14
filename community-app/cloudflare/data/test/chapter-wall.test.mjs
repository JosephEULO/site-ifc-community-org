// The chapter wall (switch chapter_wall; owner, Dec 14, 2026): a chapter's page gets its Room's wall. Off by default, and
// off nothing changes. On: only the chapter's members and coordinators, and the Super Admin (R-003), post, reply and react;
// its leads moderate and pin; guest-preview chapters show a read-only preview; every action is in the audit log.
// Made-up chapters and people only (Testwall…), never a real chapter.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

let w, admin, lead, mia, nora, ivy, visitorRoom;
let n = 0;
const DAY = 86400e3;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'wal' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `wal${n}@example.test`, `Wall Person ${n}`, `wallp${n}`, role, 'community', ''),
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
const allow = (chapterId, who) => w.db.prepare('insert or ignore into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)').bind(chapterId, who.id, new Date().toISOString(), admin.id).run();
const audits = async (like) => (await one('select count(*) as n from audit_log where summary like ?1', like)).n;
const write = (who, space, body) => post(who, '/posts', { audience: space, body });

let WALL, PREVIEW, space, previewSpace;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  [lead, mia, nora, ivy] = [await person(), await person(), await person(), await person()];
  await setModule('chapters', true);
  WALL = await chapter('testwall', 'Testwall');
  PREVIEW = await chapter('testpeek', 'Testpeek', { guestPreview: true });
  space = await roomOf(WALL);
  previewSpace = await roomOf(PREVIEW);
  assert.ok(space && previewSpace, 'both chapters have a Room');
  await post(admin, `/chapters/${WALL}/coordinators`, { profileId: lead.id });
  await allow(WALL, mia);
  assert.equal((await post(mia, `/chapters/${WALL}/join`)).body, true);
  // Nora is in the Room without being in the chapter (added to the Room by hand), and the chapter lets her take part.
  await allow(WALL, nora);
  await w.db.prepare('insert into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(space, nora.id, new Date().toISOString()).run();
  visitorRoom = space;
});
after(() => w?.mf.dispose());

test('the switch: in the catalog under Chapters, off by default; the migration seeds it off', async () => {
  const m = MODULE_CATALOG.modules.find((x) => x.id === 'chapter_wall');
  assert.ok(m, 'chapter_wall is in the catalog the Super Admin site reads');
  assert.deepEqual([m.defaultOn, m.gate, m.group], [false, 'chapters', 'rooms_events']);
  assert.equal((await one("select enabled from community_modules where id = 'chapter_wall'")).enabled, 0);
});

test('off: no wall route, and the Room works as before (a Room member outside the chapter still posts)', async () => {
  const r = await get(mia, `/chapters/${WALL}/wall`);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'module_off');
  const p = await write(nora, space, 'Testwall off: a Room post as before');
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(await audits('%chapter wall%'), 0, 'nothing is logged as a wall action while off');
  // Leads can't pin while it's off (only site moderators can, as before).
  const pin = await post(lead, `/posts/${p.body.id}/edit`, { pinned: true });
  assert.equal(pin.status, 400);
});

test('on: only the chapter’s members and coordinators, and the Super Admin, post, reply and react', async () => {
  await setModule('chapter_wall', true);
  const refused = await write(nora, space, 'Testwall: not a member');
  assert.equal(refused.status, 400);
  assert.match(refused.body.errors[0], /Only members of the Testwall chapter can post on its wall/);

  const mine = await write(mia, space, 'Testwall: hello from a member');
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  const theLead = await write(lead, space, 'Testwall: hello from the chapter lead');
  assert.equal(theLead.status, 200);
  // R-003: the Super Admin passes everywhere, without joining.
  assert.equal(await one('select 1 as x from chapter_members where chapter_id = ?1 and profile_id = ?2', WALL, admin.id), null);
  const sa = await write(admin, space, 'Testwall: hello from the Super Admin');
  assert.equal(sa.status, 200);

  // Replies and reactions follow the same rule.
  assert.equal((await post(nora, `/posts/${mine.body.id}/comments`, { body: 'Nora replies' })).status, 400);
  assert.equal((await post(nora, `/posts/${mine.body.id}/react`, { kind: 'heart' })).status, 400);
  const reply = await post(lead, `/posts/${mine.body.id}/comments`, { body: 'Welcome to the wall' });
  assert.equal(reply.status, 200);
  assert.equal((await post(mia, `/posts/${theLead.body.id}/react`, { kind: 'applause' })).status, 200);

  // Joining the chapter lets Nora in.
  assert.equal((await post(nora, `/chapters/${WALL}/join`)).body, true);
  assert.equal((await post(nora, `/posts/${mine.body.id}/react`, { kind: 'heart' })).status, 200);
});

test('on: every post, reply, reaction, taken-back reaction and own edit on the wall is in the audit log', async () => {
  const before = await audits('%on the Testwall chapter wall');
  const p = await write(mia, space, 'Testwall: logged post');
  const c = await post(lead, `/posts/${p.body.id}/comments`, { body: 'Logged reply' });
  await post(lead, `/posts/${p.body.id}/react`, { kind: 'insight' });
  await post(lead, `/posts/${p.body.id}/react`, { kind: 'insight' });
  await post(mia, `/posts/${p.body.id}/edit`, { body: 'Testwall: logged post, edited' });
  await post(lead, `/comments/${c.body.id}/edit`, { body: 'Logged reply, edited' });
  const rows = (await w.db.prepare("select summary, actor_id, target_id, detail from audit_log where summary like '%on the Testwall chapter wall' order by id desc limit 6").all()).results.reverse();
  assert.deepEqual(rows.map((r) => r.summary), [
    'Posted on the Testwall chapter wall',
    'Replied to a post on the Testwall chapter wall',
    'Reacted (insight) to a post on the Testwall chapter wall',
    'Took back their insight reaction on the Testwall chapter wall',
    'Edited their post on the Testwall chapter wall',
    'Edited their reply on the Testwall chapter wall',
  ]);
  assert.deepEqual(rows.map((r) => r.actor_id), [mia.id, lead.id, lead.id, lead.id, mia.id, lead.id]);
  assert.equal(rows[0].target_id, p.body.id);
  assert.equal(JSON.parse(rows[0].detail).chapter, WALL);
  assert.equal(await audits('%on the Testwall chapter wall'), before + 6);
});

test('on: chapter leads moderate (hide, resolve reports) and pin; members don’t pin; each is logged', async () => {
  const p = await write(mia, space, 'Testwall: pin me');
  assert.equal((await post(mia, `/posts/${p.body.id}/edit`, { pinned: true })).status, 400, 'a member can’t pin');
  const pinned = await post(lead, `/posts/${p.body.id}/edit`, { pinned: true });
  assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
  assert.equal((await one('select pinned from posts where id = ?1', p.body.id)).pinned, 1);
  assert.ok(await audits('Pinned % post'));
  // The pinned post leads the Room's feed.
  const feed = await get(mia, `/feed?space=${space}`);
  assert.equal(feed.body.rows[0].id, p.body.id);

  // Reporting and moderation are the Room's own.
  const bad = await write(nora, space, 'Testwall: a post to report');
  assert.equal((await post(mia, '/reports', { post: bad.body.id, reason: 'spam' })).status, 200);
  const report = await one('select id from reports where post_id = ?1', bad.body.id);
  assert.ok(report);
  const resolved = await post(lead, `/reports/${report.id}/resolve`, { action: 'hide' });
  assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
  assert.ok((await one('select hidden_at from posts where id = ?1', bad.body.id)).hidden_at);
  assert.ok(await audits('Hid % after a report'));
});

test('the wall route: full for members, leads and the Super Admin; locked for others; none without a Room', async () => {
  const full = (await get(mia, `/chapters/${WALL}/wall`)).body;
  assert.deepEqual([full.mode, full.can_post, full.can_pin, full.space.id, full.posts.length], ['full', true, false, space, 0]);
  const asLead = (await get(lead, `/chapters/${WALL}/wall`)).body;
  assert.deepEqual([asLead.mode, asLead.can_post, asLead.can_moderate, asLead.can_pin], ['full', true, true, true]);
  const asAdmin = (await get(admin, `/chapters/${WALL}/wall`)).body;
  assert.deepEqual([asAdmin.mode, asAdmin.can_post, asAdmin.can_pin], ['full', true, true]);
  const outsider = (await get(ivy, `/chapters/${WALL}/wall`)).body;
  assert.deepEqual([outsider.mode, outsider.can_post, outsider.posts.length], ['locked', false, 0]);
  const visitor = (await get(null, `/chapters/${WALL}/wall`)).body;
  assert.deepEqual([visitor.mode, visitor.posts.length], ['locked', 0]);
  await setModule('chapter_rooms', false);
  const bare = await chapter('testbare', 'Testbare');
  await setModule('chapter_rooms', null);
  assert.equal((await get(admin, `/chapters/${bare}/wall`)).body.mode, 'none');
  assert.equal((await get(admin, `/chapters/${crypto.randomUUID()}/wall`)).status, 404);
});

test('guest preview: a read-only preview of the newest few posts, without replies, who reacted or hidden posts', async () => {
  // Five posts and one hidden one in the preview chapter's Room, from its coordinator.
  await post(admin, `/chapters/${PREVIEW}/coordinators`, { profileId: lead.id });
  const ids = [];
  for (let i = 1; i <= 6; i++) ids.push((await write(lead, previewSpace, `Testpeek post ${i}`)).body.id);
  await post(lead, `/posts/${ids[0]}/comments`, { body: 'A reply guests don’t see' });
  await post(lead, `/posts/${ids[5]}/react`, { kind: 'heart' });
  await post(lead, `/posts/${ids[4]}/edit`, { hidden: true });

  // While the guest_preview switch is off the chapter's tick does nothing.
  assert.equal((await get(null, `/chapters/${PREVIEW}/wall`)).body.mode, 'locked');
  await setModule('guest_preview', true);
  for (const who of [null, ivy]) {
    const r = (await get(who, `/chapters/${PREVIEW}/wall`)).body;
    assert.deepEqual([r.mode, r.can_post, r.can_moderate, r.can_pin], ['preview', false, false, false]);
    assert.equal(r.posts.length, 5);
    assert.ok(!r.posts.some((x) => x.id === ids[4]), 'a hidden post isn’t previewed');
    assert.ok(r.posts.every((x) => x.comments.length === 0 && x.reactions.length === 0), 'no replies or who reacted');
    assert.equal(r.posts[0].id, ids[5], 'newest first');
  }
  // A guest still can't write there.
  assert.equal((await write(ivy, previewSpace, 'Testpeek: a guest tries')).status, 400);
  // A chapter without the tick stays locked.
  assert.equal((await get(null, `/chapters/${WALL}/wall`)).body.mode, 'locked');
  await setModule('guest_preview', false);
});

test('archived: nobody but the Super Admin posts on an archived chapter’s wall', async () => {
  await post(admin, `/chapters/${WALL}/archive`);
  assert.equal((await write(mia, visitorRoom, 'Testwall archived: member')).status, 400);
  await post(admin, `/chapters/${WALL}/restore`);
  assert.equal((await write(mia, visitorRoom, 'Testwall restored: member')).status, 200);
});

test('off again: the wall rules stop, and the Room is as before', async () => {
  await setModule('chapter_wall', false);
  assert.equal((await get(admin, `/chapters/${WALL}/wall`)).status, 404);
  const before = await audits('%chapter wall%');
  // Ivy is put in the Room by hand, as Nora was, without joining the chapter.
  await allow(WALL, ivy);
  await w.db.prepare('insert into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(space, ivy.id, new Date().toISOString()).run();
  const p = await write(ivy, space, 'Testwall off again: Room post');
  assert.equal(p.status, 200);
  assert.equal(await audits('%chapter wall%'), before);
  // A missing row reads as off too.
  await setModule('chapter_wall', null);
  assert.equal((await get(admin, `/chapters/${WALL}/wall`)).status, 404);
});
