// Leaving a voice or video message when a call isn't answered (MSG-007; migrations/0096_messenger_call_messages.sql).
// Switch messenger_call_messages starts off and needs messenger_chat_heads. The recording is uploaded through the media
// Worker, which asks here first (/media/can-upload); the message carries it, and only its two people may play it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { mediaPrefixes } from '../src/modules/memberActions.js';

const ID = 'messenger_call_messages';
let w; let media; let n = 0; let f = 0;
async function person(name, handle, { role = 'member', ai = 0, who = 'everyone' } = {}) {
  const id = crypto.randomUUID();
  const token = 'cm' + String(++n).padStart(4, '0') + 'x'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)").bind(id, `${handle}@example.test`, name, handle, role, ai),
    w.db.prepare('insert into account_settings (profile_id, who_can_message) values (?1, ?2)').bind(id, who),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who.token, body });
const get = (who, path) => w.call(path, { token: who.token });
const sql = (q, ...a) => w.db.prepare(q).bind(...a).run();
const setSwitch = (id, on) => sql('insert or replace into community_modules (id, enabled) values (?1, ?2)', id, on ? 1 : 0);
const path = (who, kind = 'voice', ext = 'mp4') => `${who.id}/${kind}-File${String(++f).padStart(6, '0')}.${ext}`;
const store = async (p, size = 1000) => { await media.put(`call-messages/${p}`, new Uint8Array(size)); return p; };
const stored = async (p) => Boolean(await media.head(`call-messages/${p}`));
const send = (who, to, clip, more = {}) => post(who, '/messages/send', { member: to.id, body: '', clip, ...more });
const canPlay = async (who, p) => (await w.call('/media/can-read', { method: 'POST', token: who?.token, body: { bucket: 'call-messages', path: p } })).body.allowed;
const canUpload = async (who, p) => (await w.call('/media/can-upload', { method: 'POST', token: who?.token, body: { bucket: 'call-messages', path: p } })).body.allowed;

let ana; let ben; let cy; let mod;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: ['MEDIA'] });
  media = await w.mf.getR2Bucket('MEDIA');
  ana = await person('Ana Reyes', 'anacm'); ben = await person('Ben Ito', 'bencm'); cy = await person('Cy Ward', 'cycm');
  mod = await person('Mo Lane', 'mocm', { role: 'moderator' });
});
after(() => w?.mf.dispose());

test('off to start, and it needs calls themselves on: no upload, no message, and the refused file is deleted', async () => {
  assert.deepEqual((await w.db.prepare('select enabled from community_modules where id = ?1').bind(ID).all()).results, [{ enabled: 0 }]);
  const p = await store(path(ana));
  assert.equal(await canUpload(ana, p), false);
  assert.deepEqual((await send(ana, ben, { path: p, ms: 4000 })).body.errors, ['Leaving a message after a call is switched off right now.']);
  assert.equal(await stored(p), false);
  await setSwitch(ID, true);
  await setSwitch('messenger_chat_heads', false);
  assert.equal(await canUpload(ana, path(ana)), false, 'calls are off');
  await sql('delete from community_modules where id = ?1', ID);
  await setSwitch('messenger_chat_heads', true);
  assert.equal(await canUpload(ana, path(ana)), false, 'a missing row is off');
  await setSwitch(ID, true);
  assert.equal(await canUpload(ana, path(ana)), true);
});

test('only your own folder and the kinds of file a recording can be', async () => {
  assert.equal(await canUpload(ana, path(ben)), false);
  assert.equal(await canUpload(null, path(ana)), false);
  assert.equal(await canUpload(ana, path(ana, 'video', 'webm')), true);
  for (const bad of [`${ana.id}/voice-Aa345678.exe`, `${ana.id}/video-Aa345678.ogg`, `${ana.id}/other-Aa345678.mp4`, `${ana.id}/../voice-Aa345678.mp4`]) assert.equal(await canUpload(ana, bad), false, bad);
});

let conv; let first;
test('it arrives as an unread message with its kind and length, notifies, and only its two people can play it', async () => {
  first = await store(path(ana), 5000);
  const r = await send(ana, ben, { path: first, ms: 32_000 });
  assert.equal(r.status, 200);
  conv = r.body;
  const msg = (await get(ben, `/conversations/${conv}/messages`)).body.at(-1);
  assert.equal(msg.body, '');
  assert.deepEqual(msg.clip, { bucket: 'call-messages', path: first, kind: 'voice', ms: 32_000, width: null, height: null });
  const row = (await get(ben, '/conversations')).body.find((c) => c.conversation_id === conv);
  assert.deepEqual([row.unread, row.last_clip], [1, 'voice']);
  assert.equal((await get(ben, '/conversations/unread-count')).body, 1);
  const told = (await w.db.prepare("select link from notifications where profile_id = ?1 and kind = 'message'").bind(ben.id).all()).results;
  assert.deepEqual(told, [{ link: `/messages/${conv}` }]);
  assert.deepEqual([await canPlay(ana, first), await canPlay(ben, first), await canPlay(cy, first), await canPlay(mod, first), await canPlay(null, first)], [true, true, false, false, false]);
  const video = await store(path(ana, 'video'), 9000);
  assert.equal((await send(ana, ben, { path: video, ms: 9000, width: 720, height: 1280 })).status, 200);
  assert.deepEqual((await get(ana, `/conversations/${conv}/messages`)).body.at(-1).clip, { bucket: 'call-messages', path: video, kind: 'video', ms: 9000, width: 720, height: 1280 });
  assert.equal((await get(ben, '/conversations')).body.find((c) => c.conversation_id === conv).last_clip, 'video');
  assert.equal((await post(ben, '/messages/send', { member: ana.id, body: 'Got it.' })).status, 200);
  assert.equal('last_clip' in (await get(ben, '/conversations')).body.find((c) => c.conversation_id === conv), false);
});

test('the limits hold on the server: length, size, a real file, once, and nothing else with it', async () => {
  const no = async (clip, words, more) => { const r = await send(ana, ben, clip, more); assert.deepEqual([r.status, r.body.errors], [400, [words]]); };
  const again = "That recording can't be sent. Record it again.";
  await no({ path: await store(path(ana)), ms: 61_001 }, 'A message can be up to 60 seconds.');
  await no({ path: await store(path(ana)), ms: 100 }, again);
  await no({ path: await store(path(ana)) }, again);
  await no({ path: path(ana), ms: 4000 }, again);
  const big = await store(path(ana), 2 * 1024 * 1024 + 1);
  await no({ path: big, ms: 4000 }, 'That recording is too large to send. Record a shorter one.');
  assert.equal(await stored(big), false, 'a refused recording is deleted');
  await no({ path: await store(path(ana)), ms: 4000 }, again, { body: 'with words' });
  await no({ path: first, ms: 32_000 }, 'That recording was already sent.');
  assert.equal(await stored(first), true, 'the one already in a message stays');
  const theirs = await store(path(ben));
  await no({ path: theirs, ms: 4000 }, again);
  assert.equal(await stored(theirs), true, "somebody else's file is never deleted");
});

test('a block, a closed inbox and an AI account all read the same, so a block is not revealed', async () => {
  const words = ["This member isn't taking messages from you."];
  const shut = await person('Dee Park', 'deecm', { who: 'nobody' });
  const robot = await person('Guide', 'guidecm', { ai: 1 });
  const wall = await person('Eli Moss', 'elicm');
  await post(wall, '/blocks', { member: ana.id, blocked: true });
  for (const to of [shut, robot, wall]) {
    const p = await store(path(ana));
    const r = await send(ana, to, { path: p, ms: 4000 });
    assert.deepEqual([r.status, r.body.errors], [400, words]);
    assert.equal(await stored(p), false);
  }
});

test('five an hour to one person, twenty in all', async () => {
  const fay = await person('Fay Lund', 'faycm');
  const others = [];
  for (let i = 0; i < 4; i++) others.push(await person(`Gus ${i}`, `guscm${i}`));
  for (const to of [ben, ...others.slice(0, 3)]) for (let i = 0; i < 5; i++) assert.equal((await send(fay, to, { path: await store(path(fay)), ms: 1000 })).status, 200);
  assert.equal(await canUpload(fay, path(fay)), false, 'no more uploads this hour either');
  assert.deepEqual((await send(fay, others[3], { path: await store(path(fay)), ms: 1000 })).body.errors, ["You've left a lot of messages in the last hour. Try again later."]);
  await sql("update direct_messages set created_at = ?2 where sender_id = ?1", fay.id, new Date(Date.now() - 2 * 3600e3).toISOString());
  for (let i = 0; i < 5; i++) assert.equal((await send(fay, ben, { path: await store(path(fay)), ms: 1000 })).status, 200);
  assert.deepEqual((await send(fay, ben, { path: await store(path(fay)), ms: 1000 })).body.errors, ["You've left a lot of messages in the last hour. Try again later."]);
  assert.equal(await canUpload(fay, path(fay)), true, 'only that person is full');
});

test('deleting it for yourself ends your own access and nobody else’s', async () => {
  await setSwitch('delete_notifications_messages', true);
  const msg = (await get(ben, `/conversations/${conv}/messages`)).body.find((m) => m.clip?.path === first);
  assert.equal((await post(ben, `/conversations/${conv}/messages/${msg.id}/delete`)).body, true);
  assert.deepEqual([await canPlay(ben, first), await canPlay(ana, first)], [false, true]);
  await setSwitch('delete_notifications_messages', false);
});

test('a report lets a moderator play that one message while the report is open; hiding it ends it for everyone', async () => {
  const p = await store(path(ana));
  await send(ana, cy, { path: p, ms: 3000 });
  const room = (await get(cy, '/conversations')).body[0].conversation_id;
  const msg = (await get(cy, `/conversations/${room}/messages`)).body[0];
  assert.equal(await canPlay(mod, p), false);
  assert.equal((await post(cy, '/chat-reports', { direct: msg.id, reason: 'harassment' })).status, 200);
  const item = (await get(mod, '/chat-reports')).body.find((i) => i.directMessageId === msg.id);
  assert.deepEqual([item.body, item.clip.path, item.clip.kind], ['', p, 'voice']);
  assert.deepEqual([await canPlay(mod, p), await canPlay(ben, p)], [true, false]);
  assert.equal((await post(mod, '/chat-reports/resolve', { direct: msg.id, action: 'hide' })).status, 200);
  assert.deepEqual([await canPlay(mod, p), await canPlay(cy, p), await canPlay(ana, p)], [false, false, false]);
});

test('the row goes with its message; erasing a member covers the files; off again, nothing plays', async () => {
  await sql('delete from direct_messages where id = (select message_id from direct_message_clips where path = ?1)', first);
  assert.equal((await w.db.prepare('select count(*) as n from direct_message_clips where path = ?1').bind(first).first()).n, 0);
  assert.ok(mediaPrefixes(ana.id).includes(`call-messages/${ana.id}/`));
  const p = await store(path(ben));
  await send(ben, ana, { path: p, ms: 2000 });
  assert.equal(await canPlay(ana, p), true);
  await setSwitch(ID, false);
  assert.equal(await canPlay(ana, p), false);
  assert.equal('clip' in (await get(ana, `/conversations/${conv}/messages`)).body.at(-1), false);
});
