// Delete notifications and messages (delete_notifications_messages; Joey, 2026-11-28: "Allow members to delete
// notifications and messages"). Notifications: one, some, or all. Messages: one message or a whole conversation, for
// yourself only, so the other person keeps their copy. Off unless its row says on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '33333333-3333-4333-8333-0000000000d1';

async function person(name, handle) {
  const id = crypto.randomUUID();
  const token = 'del' + String(++n).padStart(4, '0') + 'd'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')").bind(id, `${handle}@example.test`, name, handle),
    w.db.prepare("insert into account_settings (profile_id, who_can_message) values (?1, 'everyone')").bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(LOUNGE, id),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who.token, body });
const get = (who, path) => w.call(path, { token: who.token });
const setSwitch = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('delete_notifications_messages', ?1)").bind(on ? 1 : 0).run();
const notice = (who, detail) => w.db.prepare("insert into notifications (profile_id, kind, detail, created_at) values (?1, 'invite_accepted', ?2, ?3)").bind(who.id, detail, new Date().toISOString()).run();

let ana; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'members', 'lounge', '2026-01-01')").bind(LOUNGE).run();
  ana = await person('Ana Reyes', 'anadel');
  ben = await person('Ben Ito', 'bendel');
});
after(() => w?.mf.dispose());

test('starts off: migration 0017 adds the switch as off, and every delete is refused', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'delete_notifications_messages'").first()).enabled, 0);
  await notice(ana, 'a');
  assert.deepEqual((await post(ana, '/notifications/delete', {})).body.errors, ['Deleting notifications is switched off right now.']);
  const conv = (await post(ana, '/messages/send', { member: ben.id, body: 'hi' })).body;
  assert.deepEqual((await post(ana, `/conversations/${conv}/delete`)).body.errors, ['Deleting messages is switched off right now.']);
  assert.equal((await get(ana, `/conversations/${conv}/messages`)).body.length, 1);
});

test('notifications: delete one, then clear all; only your own', async () => {
  await setSwitch(true);
  await notice(ana, 'b'); await notice(ben, 'bens');
  const mine = (await w.db.prepare('select id from notifications where profile_id = ?1 order by id').bind(ana.id).all()).results;
  assert.ok(mine.length >= 2);
  const bens = (await w.db.prepare('select id from notifications where profile_id = ?1').bind(ben.id).all()).results;
  // Ben's id in Ana's list deletes nothing of Ben's.
  assert.equal((await post(ana, '/notifications/delete', { ids: [mine[0].id, bens[0].id] })).body.count, 1);
  assert.equal((await w.db.prepare('select count(*) as n from notifications where profile_id = ?1').bind(ana.id).first()).n, mine.length - 1);
  await post(ana, '/notifications/delete', {});
  assert.equal((await w.db.prepare('select count(*) as n from notifications where profile_id = ?1').bind(ana.id).first()).n, 0);
  assert.ok((await w.db.prepare('select count(*) as n from notifications where profile_id = ?1').bind(ben.id).first()).n >= 1, 'Ben keeps his');
  await setSwitch(false);
});

test('messages: delete one for yourself, the other person keeps it', async () => {
  await setSwitch(true);
  const conv = (await post(ana, '/messages/send', { member: ben.id, body: 'second' })).body;
  const msgs = (await get(ana, `/conversations/${conv}/messages`)).body;
  const last = msgs[msgs.length - 1];
  assert.equal((await post(ana, `/conversations/${conv}/messages/${last.id}/delete`)).body, true);
  assert.ok(!(await get(ana, `/conversations/${conv}/messages`)).body.some((m) => m.id === last.id), 'gone for Ana');
  assert.ok((await get(ben, `/conversations/${conv}/messages`)).body.some((m) => m.id === last.id), 'Ben still has it');
  assert.equal((await get(ana, '/conversations')).body[0].last_body, 'hi', 'the list shows the last message Ana still has');
  const outsider = await person('Out Sider', 'outdel');
  assert.deepEqual((await post(outsider, `/conversations/${conv}/messages/${msgs[0].id}/delete`)).body.errors, ["That conversation isn't yours."]);
  await setSwitch(false);
});

test('messages: delete a whole conversation for yourself; a newer message brings it back with only what came after', async () => {
  await setSwitch(true);
  const conv = (await get(ana, '/conversations')).body[0].conversation_id;
  assert.equal((await post(ana, `/conversations/${conv}/delete`)).body, true);
  assert.equal((await get(ana, '/conversations')).body.length, 0, 'gone from Ana\'s list');
  assert.deepEqual((await get(ana, `/conversations/${conv}/messages`)).body, []);
  assert.ok((await get(ben, `/conversations/${conv}/messages`)).body.length >= 2, 'Ben keeps the whole conversation');
  assert.equal((await get(ben, '/conversations')).body.length, 1);
  await new Promise((r) => setTimeout(r, 5));
  await post(ben, '/messages/send', { member: ana.id, body: 'still there?' });
  const back = (await get(ana, '/conversations')).body;
  assert.equal(back.length, 1);
  assert.equal(back[0].unread, 1);
  assert.equal((await get(ana, '/conversations/unread-count')).body, 1, 'only the newer incoming message counts');
  assert.deepEqual((await get(ana, `/conversations/${conv}/messages`)).body.map((m) => m.body), ['still there?']);
  const incoming = (await get(ana, `/conversations/${conv}/messages`)).body[0];
  assert.equal((await post(ana, `/conversations/${conv}/messages/${incoming.id}/delete`)).body, true);
  assert.equal((await get(ana, '/conversations/unread-count')).body, 0, 'a message hidden by its recipient does not count');
  // Switched off again, everything shows as before (nothing was removed).
  await setSwitch(false);
  assert.ok((await get(ana, `/conversations/${conv}/messages`)).body.length >= 3);
});
