// Member activity timeline (member_activity_timeline) in the real Worker (Miniflare) with every migration applied: off until
// switched on, my own timeline and what goes on it (and what never does), who sees it, blocks, deleted and hibernated
// members, paging, and View as.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { readCursor } from '../../worker/routes.js';

test('readCursor takes only an "at|kind:id" cursor', () => {
  assert.deepEqual(readCursor('2026-12-30T10:00:00.000Z|post:abc-123'), { at: '2026-12-30T10:00:00.000Z', k: 'post:abc-123' });
  for (const bad of [null, '', 'nope', '2026-12-30|post:x', '2026-12-30T10:00:00.000Z|post', "2026-12-30T10:00:00.000Z|post:x' or 1=1", 'x'.repeat(200)]) {
    assert.equal(readCursor(bad), null, String(bad));
  }
});

let w;
let n = 0;
async function person(role = 'member', name) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, 'community', '')")
    .bind(id, `tl${n}@example.test`, name ?? `Timeline ${n}`, `tltimeline${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle: `tltimeline${n}` };
}
const ME = '/m/member-activity-timeline/me';
const of = (who) => `/m/member-activity-timeline/u/${who.handle}`;
const get = (who, path, headers) => w.call(path, { token: who?.token, headers });
const put = (who, path, body = {}, headers) => w.call(path, { method: 'PUT', token: who?.token, body, headers });
const switchTo = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('member_activity_timeline', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const post = (author, { visibility = 'members', space = null, title = null, body = 'Hello', at, hidden = false, trashed = false } = {}) => {
  const id = crypto.randomUUID();
  return w.db.prepare(`insert into posts (id, author_id, space_id, visibility, body, title, created_at, hidden_at, trashed_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
    .bind(id, author.id, space, visibility, body, title, at ?? new Date().toISOString(), hidden ? new Date().toISOString() : null, trashed ? new Date().toISOString() : null).run().then(() => id);
};
const project = (owner, { title = 'A project', kind = 'project', space = null, demo = 0, at } = {}) => {
  const id = crypto.randomUUID();
  return w.db.prepare(`insert into projects (id, title, kind, stage, summary, owner_id, space_id, is_demo, created_at) values (?1, ?2, ?3, 'development', 'About it', ?4, ?5, ?6, ?7)`)
    .bind(id, title, kind, owner?.id ?? null, space, demo, at ?? new Date().toISOString()).run().then(() => id);
};
const event = (host, { title = 'An event', approval = 'approved', status = 'scheduled', at } = {}) => {
  const id = crypto.randomUUID();
  return w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, created_by, approval, status, created_at) values (?1, ?2, 'meetup', '2027-02-01T18:00:00.000Z', 'Newark', 'Come by', ?3, ?4, ?5, ?6)`)
    .bind(id, title, host.id, approval, status, at ?? new Date().toISOString()).run().then(() => id);
};
const space = async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into spaces (id, slug, name, visibility) values (?1, ?2, 'A Room', 'private')").bind(id, `room-${id.slice(0, 8)}`).run();
  return id;
};

let boss; let ann; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin'); ann = await person('member', 'Ann Lee'); ben = await person('member', 'Ben Cruz');
});
after(() => w?.mf.dispose());

test('with no switch row every route is 404 module_off; visitors are asked to sign in once it is on', async () => {
  for (const who of [ann, boss]) assert.equal((await get(who, ME)).body.error, 'module_off');
  await switchTo(true);
  assert.equal((await get(null, ME)).status, 401);
  assert.equal((await get(null, of(ann))).status, 401);
});

test('my own timeline lists only what is out in the open, newest first, and starts as only me', async () => {
  await switchTo(true);
  const room = await space();
  const shown = await post(ann, { title: 'Looking for a gaffer', at: '2026-12-29T10:00:00.000Z' });
  const pub = await post(ann, { visibility: 'public', body: '  First table read went great  ', at: '2026-12-28T10:00:00.000Z' });
  await post(ann, { visibility: 'space', space: room, title: 'Room only' });
  await post(ann, { visibility: 'members', space: room, title: 'Room members post' });
  await post(ann, { title: 'Hidden one', hidden: true });
  await post(ann, { title: 'Binned one', trashed: true });
  const proj = await project(ann, { title: 'Night Bus', at: '2026-12-20T10:00:00.000Z' });
  await project(ann, { title: 'Demo project', demo: 1 });
  await project(ann, { title: 'Room project', space: room });
  const theirs = await project(ben, { title: 'Ben’s doc', kind: 'challenge', at: '2026-12-10T10:00:00.000Z' });
  await w.db.prepare("insert into project_members (project_id, profile_id, joined_at) values (?1, ?2, '2026-12-21T10:00:00.000Z')").bind(theirs, ann.id).run();
  await w.db.prepare("insert into project_members (project_id, profile_id) values (?1, ?2)").bind(proj, ann.id).run();
  const ev = await event(ann, { title: 'Table read', at: '2026-12-15T10:00:00.000Z' });
  await event(ann, { title: 'Waiting for approval', approval: 'pending' });
  await event(ann, { title: 'Called off', status: 'cancelled' });
  await w.db.prepare("update profiles set created_at = '2026-12-01T10:00:00.000Z' where id = ?1").bind(ann.id).run();

  const r = await get(ann, ME);
  assert.equal(r.status, 200);
  assert.equal(r.body.shown, 'only_me');
  assert.deepEqual(r.body.person, { handle: ann.handle, display_name: 'Ann Lee' });
  assert.deepEqual(r.body.items.map((i) => [i.kind, i.id, i.title]), [
    ['post', shown, 'Looking for a gaffer'],
    ['post', pub, 'First table read went great'],
    ['challenge_joined', theirs, 'Ben’s doc'],
    ['project', proj, 'Night Bus'],
    ['event', ev, 'Table read'],
    ['joined', null, ''],
  ]);
  assert.equal(r.body.next, null);
  assert.equal(JSON.stringify(r.body).includes('@example.test'), false, 'no emails');
});

test('only members I show it to see it; blocks, deleted and hibernated members read as not here', async () => {
  await switchTo(true);
  assert.equal((await get(ben, of(ann))).status, 404, 'only me to start');
  assert.equal((await put(ann, ME, { shown: 'everyone' })).status, 400);
  assert.deepEqual((await put(ann, ME, { shown: 'members' })).body, { shown: 'members' });
  const seen = await get(ben, of(ann));
  assert.deepEqual([seen.status, seen.body.own, seen.body.person.display_name], [200, false, 'Ann Lee']);
  assert.ok(seen.body.items.length > 0);
  assert.equal((await get(ann, of(ann))).body.own, true);

  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ann.id, ben.id).run();
  assert.equal((await get(ben, of(ann))).status, 404, 'blocked by Ann');
  await w.db.prepare('delete from member_blocks').run();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ben.id, ann.id).run();
  assert.equal((await get(ben, of(ann))).status, 404, 'Ben blocked Ann');
  await w.db.prepare('delete from member_blocks').run();

  const now = new Date().toISOString();
  await w.db.prepare(`insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)
    on conflict (profile_id) do update set hibernated_at = excluded.hibernated_at`).bind(ann.id, now).run();
  assert.equal((await get(ben, of(ann))).status, 404, 'hibernated');
  await w.db.prepare('update member_activity set hibernated_at = null where profile_id = ?1').bind(ann.id).run();
  assert.equal((await get(ben, of(ann))).status, 200, 'back from hibernation');
  const gone = await person();
  await put(gone, ME, { shown: 'members' });
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, now).run();
  assert.equal((await get(ben, of(gone))).status, 404, 'deleted');
  assert.equal((await get(ben, '/m/member-activity-timeline/u/no-such-person')).status, 404);
  assert.equal((await get(ben, "/m/member-activity-timeline/u/a'b")).status, 404);

  assert.deepEqual((await put(ann, ME, { shown: 'only_me' })).body, { shown: 'only_me' });
  assert.equal((await get(ben, of(ann))).status, 404, 'back to only me');
});

test('a project under an open report, and items from an area that is switched off, stay off the timeline', async () => {
  await switchTo(true);
  const fay = await person('member', 'Fay Ito');
  const reported = await project(fay, { title: 'Reported one' });
  const cleared = await project(fay, { title: 'Report closed' });
  const kept = await project(fay, { title: 'Fine one' });
  const challenge = await project(fay, { title: 'A challenge', kind: 'challenge' });
  const ev = await event(fay, { title: 'Open mic' });
  await w.db.prepare("insert into project_reports (project_id, reporter_id, reason, status) values (?1, ?2, 'spam', 'open'), (?3, ?2, 'spam', 'dismissed')")
    .bind(reported, ann.id, cleared).run();
  const ids = async () => (await get(fay, ME)).body.items.map((i) => i.id).filter(Boolean);
  assert.deepEqual((await ids()).sort(), [cleared, kept, challenge, ev].sort());
  const area = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
  await area('projects', false); await area('challenges', false); await area('events', false);
  assert.deepEqual(await ids(), []);
  await area('projects', true);
  assert.deepEqual((await ids()).sort(), [cleared, kept].sort());
  await area('challenges', true); await area('events', true);
});

test('pages of 25, newest first, with no item twice even when times tie', async () => {
  await switchTo(true);
  const cal = await person('member', 'Cal Diaz');
  await w.db.prepare("update profiles set created_at = '2026-01-01T00:00:00.000Z' where id = ?1").bind(cal.id).run();
  const same = '2026-06-01T12:00:00.000Z';
  for (let i = 0; i < 30; i += 1) await post(cal, { title: `Post ${i}`, at: i < 10 ? same : new Date(Date.UTC(2026, 6, 1 + i)).toISOString() });
  const first = (await get(cal, ME)).body;
  assert.equal(first.items.length, 25);
  assert.ok(first.next);
  const second = (await get(cal, `${ME}?before=${encodeURIComponent(first.next)}`)).body;
  assert.equal(second.items.length, 6, '5 posts and the joined line');
  assert.equal(second.next, null);
  const all = [...first.items, ...second.items];
  assert.equal(new Set(all.map((i) => `${i.kind}:${i.id}`)).size, 31);
  for (let i = 1; i < all.length; i += 1) assert.ok(all[i - 1].at >= all[i].at, 'newest first');
  assert.equal((await get(cal, `${ME}?before=garbage`)).body.items.length, 25, 'a bad cursor reads as the first page');
});

test('View as can look but not change who sees it', async () => {
  await switchTo(true);
  await w.db.prepare("insert into community_modules (id, enabled) values ('view_as', 1) on conflict (id) do update set enabled = 1").run();
  const asMember = { 'X-View-As': 'community' };
  assert.equal((await get(boss, ME, asMember)).status, 200);
  const r = await put(boss, ME, { shown: 'members' }, asMember);
  assert.equal(r.status, 403);
});
