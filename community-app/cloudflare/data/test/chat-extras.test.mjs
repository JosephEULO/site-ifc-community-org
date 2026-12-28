// Docked desktop chat extras (Joey, 2026-11-28: "Build it"): photos in messages (chat_photos), reactions
// (message_reactions) and the "seen" photo (read_receipts). Each is off unless its row says on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person(name, handle) {
  const id = crypto.randomUUID();
  const token = 'cx' + String(++n).padStart(4, '0') + 'x'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')").bind(id, `${handle}@example.test`, name, handle),
    w.db.prepare("insert into account_settings (profile_id, who_can_message) values (?1, 'everyone')").bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who.token, body });
const get = (who, path) => w.call(path, { token: who.token });
const setSwitch = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();

let ana; let ben; let cy; let conv;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  ana = await person('Ana Reyes', 'anacx');
  ben = await person('Ben Ito', 'bencx');
  cy = await person('Cy Ward', 'cycx');
  conv = (await post(ana, '/messages/send', { member: ben.id, body: 'Call time is 7.' })).body;
});
after(() => w?.mf.dispose());

test('all three start off: migration 0019 adds the rows as off', async () => {
  const rows = (await w.db.prepare("select id, enabled from community_modules where id in ('chat_photos', 'message_reactions', 'read_receipts') order by id").all()).results;
  assert.deepEqual(rows, [{ id: 'chat_photos', enabled: 0 }, { id: 'message_reactions', enabled: 0 }, { id: 'read_receipts', enabled: 0 }]);
  const path = `${ana.id}/11111111-1111-4111-8111-111111111111.webp`;
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: '', image: { path } })).body.errors, ['Photos in messages are switched off right now.']);
  const msg = (await get(ben, `/conversations/${conv}/messages`)).body[0];
  assert.deepEqual((await post(ben, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '❤️' })).body.errors, ['Reactions are switched off right now.']);
  assert.equal('their_read_at' in (await get(ana, '/conversations')).body[0], false);
});

test('chat_photos: send your own uploaded photo; both people can read it, nobody else', async () => {
  await setSwitch('chat_photos', true);
  const path = `${ana.id}/22222222-2222-4222-8222-222222222222.webp`;
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: '', image: { path: `${ben.id}/x.webp` } })).body.errors, ["That photo can't be sent. Upload it again."]);
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: '', image: { path: `${ana.id}/../x.webp` } })).body.errors, ["That photo can't be sent. Upload it again."]);
  assert.equal((await post(ana, '/messages/send', { member: ben.id, body: '', image: { path, width: 1200, height: 800 } })).status, 200);
  const last = (await get(ben, `/conversations/${conv}/messages`)).body.at(-1);
  assert.deepEqual(last.image, { bucket: 'post-images', path, width: 1200, height: 800 });
  assert.equal(last.body, '');
  const canRead = async (who) => (await w.call('/media/can-read', { method: 'POST', token: who.token, body: { bucket: 'post-images', path } })).body.allowed;
  assert.equal(await canRead(ana), true);
  assert.equal(await canRead(ben), true, 'the person it was sent to');
  assert.equal(await canRead(cy), false, 'nobody else');
  await setSwitch('chat_photos', false);
  assert.equal(await canRead(ben), false, 'switched off again');
});

test('chat_photos with delete_notifications_messages: a photo you deleted for yourself is no longer yours to read', async () => {
  await setSwitch('chat_photos', true);
  await setSwitch('delete_notifications_messages', true);
  const path = `${ana.id}/33333333-3333-4333-8333-333333333333.webp`;
  assert.equal((await post(ana, '/messages/send', { member: ben.id, body: '', image: { path } })).status, 200);
  const photo = (await get(ben, `/conversations/${conv}/messages`)).body.at(-1);
  assert.equal(photo.image?.path, path, 'messages carry the photo with delete-for-me on too');
  const canRead = async (who) => (await w.call('/media/can-read', { method: 'POST', token: who.token, body: { bucket: 'post-images', path } })).body.allowed;
  assert.equal(await canRead(ben), true);
  assert.equal((await post(ben, `/conversations/${conv}/messages/${photo.id}/delete`)).body, true);
  assert.equal(await canRead(ben), false, 'gone for Ben');
  assert.equal(await canRead(ana), true, 'the sender still has it');
  await setSwitch('delete_notifications_messages', false);
  await setSwitch('chat_photos', false);
});

test('message_reactions: one reaction each, changed or taken back, only from the shown set', async () => {
  await setSwitch('message_reactions', true);
  const msg = (await get(ben, `/conversations/${conv}/messages`)).body[0];
  assert.deepEqual((await post(ben, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '🍕' })).body.errors, ['Pick one of the reactions shown.']);
  assert.deepEqual((await post(cy, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '❤️' })).body.errors, ["That conversation isn't yours."]);
  await post(ben, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '❤️' });
  await post(ana, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '❤️' });
  assert.deepEqual((await get(ana, `/conversations/${conv}/messages`)).body[0].reactions, [{ emoji: '❤️', count: 2, mine: true }]);
  await post(ben, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: '👍' });
  const r = (await get(ben, `/conversations/${conv}/messages`)).body[0].reactions;
  assert.deepEqual(r.map((x) => [x.emoji, x.count, x.mine]).sort(), [['❤️', 1, false], ['👍', 1, true]].sort());
  await post(ben, `/conversations/${conv}/messages/${msg.id}/react`, { emoji: null });
  assert.deepEqual((await get(ana, `/conversations/${conv}/messages`)).body[0].reactions, [{ emoji: '❤️', count: 1, mine: true }]);
  await setSwitch('message_reactions', false);
  assert.equal('reactions' in (await get(ana, `/conversations/${conv}/messages`)).body[0], false);
});

test('read_receipts: the other person\'s read mark, for the seen photo', async () => {
  await setSwitch('read_receipts', true);
  assert.equal((await get(ana, '/conversations')).body[0].their_read_at, null, 'Ben has not read it yet');
  await post(ben, `/conversations/${conv}/read`);
  assert.ok((await get(ana, '/conversations')).body[0].their_read_at, 'now he has');
  await setSwitch('read_receipts', false);
});
