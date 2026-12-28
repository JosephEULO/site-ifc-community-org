// Green Rooms (src/modules/greenRooms.js, migrations/0049). A member who becomes a member through another member's
// invite link lands in the inviter's Green Room, made the first time. The switch green_rooms starts off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { runGreenRoomsBackfill } from '../src/modules/greenRooms.js';

let w;
let n = 0;
let admin;
const people = {};

async function person({ name, handle, role = 'member', isAi = 0 }) {
  const id = crypto.randomUUID();
  const token = 'tok-grn' + String(++n).padStart(4, '0') + 'g'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)")
      .bind(id, `grn${n}@example.test`, name, handle, role, isAi),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
  ]);
  people[handle] = { id, token, name };
  return people[handle];
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const roomOf = (who) => first('select * from spaces where green_room_of = ?1', who.id);
const count = async (sql, ...b) => (await first(sql, ...b)).n;
const inRoom = async (room, who) => Boolean(await first('select 1 as x from space_members where space_id = ?1 and profile_id = ?2', room.id, who.id));
async function linkOf(who) { return (await post(who, '/billing/referral-link')).body.token; }
/** Becomes a member through `inviter`'s link, the way Join does. */
const claim = async (who, inviter) => post(who, '/billing/referral-claim', { token: await linkOf(inviter) });

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  if (!(await first('select 1 as x from billing_settings where id = ?1', 1))) await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  admin = await person({ name: 'Sam Admin', handle: 'samadmin', role: 'super_admin' });
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: a referral while it is off makes no room and adds nobody', async () => {
  assert.equal((await first("select enabled from community_modules where id = 'green_rooms'")).enabled, 0, 'migration seeds the switch off');
  const host = await person({ name: 'Ines Okafor', handle: 'inesokafor' });
  const guest = await person({ name: 'Theo Park', handle: 'theopark' });
  assert.equal((await claim(guest, host)).status, 200);
  assert.ok(await first('select 1 as x from referrals where referred_id = ?1', guest.id), 'the referral itself is recorded');
  assert.equal(await roomOf(host), null, 'no Green Room while the switch is off');
  assert.equal(await count('select count(*) as n from green_room_auto_adds'), 0);
});

test('switching it on runs the backfill: rooms for earlier referrals, members added, audited with counts', async () => {
  const host = await first("select id from profiles where handle = 'inesokafor'");
  const r = await post(admin, '/admin/modules/green_rooms', { on: true });
  assert.equal(r.status, 200);
  const room = await first('select * from spaces where green_room_of = ?1', host.id);
  assert.ok(room, 'the backfill made the earlier inviter a Green Room');
  assert.equal(room.name, "Ines Okafor's Green Room");
  assert.equal(room.visibility, 'application', 'reuses the Application only type');
  assert.equal(room.kind, 'group');
  const guest = await first("select id from profiles where handle = 'theopark'");
  assert.ok(await first('select 1 as x from space_members where space_id = ?1 and profile_id = ?2', room.id, guest.id), 'the earlier member was added');
  assert.ok(await first('select 1 as x from space_moderators where space_id = ?1 and profile_id = ?2', room.id, host.id), 'the inviter hosts it');
  const line = await first("select summary from audit_log where area = 'module' and action = 'backfill' order by created_at desc limit 1");
  assert.equal(line.summary, 'Green Rooms backfill: 1 rooms made, 1 members added');
  const again = await runGreenRoomsBackfill({ DB: w.db });
  assert.deepEqual(again, { rooms: 0, added: 0, checked: 0 }, 'a second run finds nothing to do');
});

test('a new referral makes the room once, adds the member with a note, and never duplicates', async () => {
  const host = await person({ name: 'Mara Quinn', handle: 'maraquinn' });
  const a = await person({ name: 'Ola Kim', handle: 'olakim' });
  const b = await person({ name: 'Ravi Shah', handle: 'ravishah' });
  await claim(a, host);
  await claim(b, host);
  assert.equal(await count('select count(*) as n from spaces where green_room_of = ?1', host.id), 1, 'one room, not two');
  const room = await roomOf(host);
  assert.ok(await inRoom(room, a) && await inRoom(room, b));
  assert.equal(await count('select count(*) as n from space_members where space_id = ?1 and profile_id = ?2', room.id, host.id), 1, 'the inviter is in it once');
  const notes = (await get(a, '/notifications')).body;
  const note = notes.find((x) => x.kind === 'green_room_added');
  assert.ok(note, 'the new member gets a note');
  assert.equal(note.detail, 'Mara Quinn', 'saying whose Green Room it is');
  const state = (await get(a, `/green-rooms/${room.id}`)).body;
  assert.equal(state.addedAutomatically, true, 'the room page shows the join note');
  assert.equal(state.host.displayName, 'Mara Quinn');
  // Running the backfill again changes nothing.
  assert.deepEqual(await runGreenRoomsBackfill({ DB: w.db }), { rooms: 0, added: 0, checked: 0 });
  assert.equal(await count('select count(*) as n from space_members where space_id = ?1', room.id), 3);
});

test('leaving works and the member is not added back; the host stays', async () => {
  const host = await first("select id from profiles where handle = 'maraquinn'");
  const room = await first('select * from spaces where green_room_of = ?1', host.id);
  const a = people.olakim;
  const r = await post(a, `/spaces/${room.id}/leave`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await inRoom(room, a), false);
  await runGreenRoomsBackfill({ DB: w.db });
  assert.equal(await inRoom(room, a), false, 'the backfill does not put a leaver back');
  const h = await post(people.maraquinn, `/spaces/${room.id}/leave`);
  assert.equal(h.status, 400);
  assert.deepEqual(h.body.errors, ['You host this Green Room, so you stay in it.']);
});

test('others see it, ask to join; the host approves; a non-host is denied; a Super Admin answer is audited', async () => {
  const host = await person({ name: 'Lena Fox', handle: 'lenafox' });
  const g = await person({ name: 'Dee Moss', handle: 'deemoss' });
  await claim(g, host);
  const room = await roomOf(host);
  const outsider = await person({ name: 'Kai Ruiz', handle: 'kairuiz' });
  const other = await person({ name: 'Zoe Hart', handle: 'zoehart' });
  const listed = (await get(outsider, '/spaces')).body.find((s) => s.id === room.id);
  assert.ok(listed, 'other members see it in Rooms');
  assert.equal(listed.green_room_host_name, 'Lena Fox');
  assert.equal((await post(outsider, `/spaces/${room.id}/join`)).status, 400, 'no joining without approval');
  const asked = await post(outsider, `/green-rooms/${room.id}/ask`, { message: 'Hi!' });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal((await post(outsider, `/green-rooms/${room.id}/ask`)).status, 400, 'one waiting request at a time');
  const hostState = (await get(host, `/green-rooms/${room.id}`)).body;
  assert.equal(hostState.requests.length, 1);
  assert.equal((await get(other, `/green-rooms/${room.id}`)).body.requests.length, 0, 'only the host sees requests');
  const denied = await post(other, `/green-room-requests/${asked.body.id}/answer`, { accept: true });
  assert.equal(denied.status, 403);
  assert.equal(await inRoom(room, outsider), false);
  const ok = await post(host, `/green-room-requests/${asked.body.id}/answer`, { accept: true });
  assert.equal(ok.status, 200);
  assert.equal(await inRoom(room, outsider), true, 'approved by the inviter');
  assert.equal(await count("select count(*) as n from audit_log where area = 'green_room'"), 0, "the host's own answer is not an admin action");
  const asked2 = await post(other, `/green-rooms/${room.id}/ask`);
  const sa = await post(admin, `/green-room-requests/${asked2.body.id}/answer`, { accept: false });
  assert.equal(sa.status, 200);
  const line = await first("select summary, action, target_id from audit_log where area = 'green_room' order by created_at desc limit 1");
  assert.deepEqual({ ...line }, { summary: "Declined a request to join Lena Fox's Green Room", action: 'decline', target_id: room.id });
  assert.equal(await inRoom(room, other), false);
});

test('a deleted or AI inviter gets no room; a trashed room is never replaced', async () => {
  const gone = await person({ name: 'Pat Gone', handle: 'patgone' });
  const robot = await person({ name: 'Bot', handle: 'botty', isAi: 1 });
  const g1 = await person({ name: 'Uma Vale', handle: 'umavale' });
  const g2 = await person({ name: 'Ivo Dane', handle: 'ivodane' });
  const tok1 = await linkOf(gone);
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, new Date().toISOString()).run();
  await post(g1, '/billing/referral-claim', { token: tok1 });
  await w.db.prepare('insert into referrals (referred_id, referrer_id, joined_at) values (?1, ?2, ?3)').bind(g2.id, robot.id, new Date().toISOString()).run();
  await runGreenRoomsBackfill({ DB: w.db });
  assert.equal(await roomOf(gone), null);
  assert.equal(await roomOf(robot), null);
  const host = await first("select id from profiles where handle = 'lenafox'");
  await w.db.prepare('update spaces set trashed_at = ?2 where green_room_of = ?1').bind(host.id, new Date().toISOString()).run();
  const late = await person({ name: 'Nell Ash', handle: 'nellash' });
  await w.db.prepare('insert into referrals (referred_id, referrer_id, joined_at) values (?1, ?2, ?3)').bind(late.id, host.id, new Date().toISOString()).run();
  await runGreenRoomsBackfill({ DB: w.db });
  assert.equal(await count('select count(*) as n from spaces where green_room_of = ?1', host.id), 1, 'still the one trashed room');
});

test('while the switch is off Green Rooms are hidden from members, not the Super Admin', async () => {
  await setModule('green_rooms', false);
  const host = await first("select id from profiles where handle = 'maraquinn'");
  const room = await first('select * from spaces where green_room_of = ?1', host.id);
  const viewer = await person({ name: 'Ada Bell', handle: 'adabell' });
  assert.equal((await get(viewer, '/spaces')).body.some((s) => s.id === room.id), false);
  assert.equal((await get(viewer, `/green-rooms/${room.id}`)).body, null);
  assert.equal((await get(admin, '/spaces')).body.some((s) => s.id === room.id), true);
  assert.equal((await post(viewer, `/green-rooms/${room.id}/ask`)).status, 400);
  const late = await person({ name: 'Eli Stone', handle: 'elistone' });
  const before = await count('select count(*) as n from space_members where space_id = ?1', room.id);
  assert.equal((await claim(late, people.maraquinn)).status, 200);
  assert.ok(await first('select 1 as x from referrals where referred_id = ?1', late.id), 'the referral is still recorded');
  assert.equal(await count('select count(*) as n from space_members where space_id = ?1', room.id), before, 'nobody added while off');
});

test('R-003: every Super Admin write inside a Green Room they do not host is audited, with ids only', async () => {
  await setModule('green_rooms', true);
  const host = await person({ name: 'Kit Rowe', handle: 'kitrowe' });
  const g1 = await person({ name: 'Ana Toth', handle: 'anatoth' });
  const g2 = await person({ name: 'Bo Hale', handle: 'bohale' });
  await claim(g1, host);
  await claim(g2, host);
  const room = await roomOf(host);
  const lines = async () => (await w.db.prepare("select summary, action, target_id, detail from audit_log where area = 'green_room' and target_id = ?1 order by rowid").bind(room.id).all()).results;
  const ok = async (r, what) => assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body)}`);

  // The host's own writes are not admin actions.
  await ok(await post(host, `/spaces/${room.id}/about`, { text: 'Our corner of the Collective.' }), 'host edits About');
  assert.equal((await lines()).length, 0);

  const secret = 'A private note the audit must never copy.';
  await ok(await post(admin, `/spaces/${room.id}/about`, { text: secret }), 'edit About');
  await ok(await post(admin, `/admin/spaces/${room.id}/settings`, { name: 'Kit Rowe’s Green Room (renamed)' }), 'rename');
  await ok(await post(admin, `/green-rooms/${room.id}/members/${g2.id}/remove`), 'remove a member');
  assert.equal(await inRoom(room, g2), false);
  await ok(await post(admin, `/spaces/${room.id}/join`), 'add (join)');
  const made = await post(admin, '/posts', { body: secret, audience: room.id });
  await ok(made, 'post in the room');
  const postId = made.body?.id ?? (await first('select id from posts where space_id = ?1 order by created_at desc limit 1', room.id)).id;
  await ok(await post(admin, '/trash', { kind: 'post', item: postId }), 'trash a post');
  const asked = await post(people.adabell ?? await person({ name: 'Ada Bell', handle: 'adabell' }), `/green-rooms/${room.id}/ask`);
  await ok(asked, 'ask');
  await ok(await post(admin, `/green-room-requests/${asked.body.id}/answer`, { accept: true }), 'answer a request');
  await ok(await post(admin, '/trash', { kind: 'space', item: room.id }), 'trash the room');

  const got = await lines();
  const routes = got.filter((l) => l.action === 'super_admin_action').map((l) => JSON.parse(l.detail).route);
  assert.deepEqual(routes, ['POST /spaces/:id/about', 'POST /admin/spaces/:id/settings', 'POST /green-rooms/:id/members/:pid/remove',
    'POST /spaces/:id/join', 'POST /posts', 'POST /trash', 'POST /trash']);
  assert.equal(got.filter((l) => l.action === 'approve').length, 1, 'the request answer keeps its own line, once');
  const removed = got.find((l) => JSON.parse(l.detail).route === 'POST /green-rooms/:id/members/:pid/remove');
  assert.equal(JSON.parse(removed.detail).member, g2.id, 'ids are kept');
  assert.equal(JSON.parse(got.filter((l) => JSON.parse(l.detail).route === 'POST /trash')[0].detail).post, postId);
  assert.equal(JSON.parse(got.at(-1).detail).space, room.id, 'trashing the room is logged');
  assert.ok(got.every((l) => !l.detail.includes(secret) && !l.summary.includes(secret)), 'no message text');

  // A refused write writes nothing.
  const before = (await lines()).length;
  assert.equal((await post(admin, `/green-rooms/${room.id}/members/${host.id}/remove`)).status, 400);
  assert.equal((await lines()).length, before);
});

test('R-003: Super Admin hiding a Room Chat message in a Green Room is audited, without the message', async () => {
  await setModule('green_rooms', true);
  const host = await person({ name: 'Lou Park', handle: 'loupark' });
  const g = await person({ name: 'Mo Reid', handle: 'moreid' });
  await claim(g, host);
  const room = await roomOf(host);
  await w.db.prepare("insert or replace into space_modules (space_id, module_id, enabled) values (?1, 'room_chat', 1)").bind(room.id).run();
  const words = 'Secret chat words';
  const sent = await post(g, `/spaces/${room.id}/chat`, { body: words });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  const msg = sent.body?.id ?? (await first('select id from room_chat_messages where space_id = ?1', room.id)).id;
  const hid = await post(admin, `/spaces/${room.id}/chat/${msg}/hide`, { hidden: true });
  assert.ok(hid.status < 300, JSON.stringify(hid.body));
  const line = await first("select detail, summary from audit_log where area = 'green_room' and target_id = ?1 and action = 'super_admin_action'", room.id);
  assert.equal(JSON.parse(line.detail).message, msg);
  assert.ok(!line.detail.includes(words) && !line.summary.includes(words));
});
