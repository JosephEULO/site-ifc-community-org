// Recording a meeting (REC-001; migrations/0088_meeting_recording.sql). Switch meeting_recording starts off. On: only the host
// can ask; it starts only once everyone here has agreed, checked by the data service; nobody who hasn't is connected while it
// runs; anyone who changes their mind stops it; the host and the people who were in it can watch, nobody else; it goes after
// 30 days, when its host or the Super Admin deletes it, and with its host. A call between members can't be recorded at all.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { runMeetingRecordings } from '../src/modules/meetingRecording.js';
import { eraseStatements } from '../src/modules/operations.js';
import { runMediaBackup } from '../src/modules/mediaBackup.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const ID = 'meeting_recording';
const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
const BINDINGS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40) };
let w; let n = 0; let rtcSeq = 0; let broken = false;
/** What each pretend Cloudflare session receives. */
const sessions = new Map();

async function fakeOutside(req) {
  const url = new URL(req.url);
  const body = req.method === 'GET' ? null : await req.json().catch(() => null);
  const ok = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.hostname !== 'rtc.live.cloudflare.com') return new Response('no', { status: 404 });
  const sid = url.pathname.match(/\/sessions\/([^/]+)/)?.[1];
  if (broken) return new Response('no', { status: 500 });
  if (sid === 'new') { const id = 'sess' + String(++rtcSeq).padStart(8, '0'); sessions.set(id, []); return ok({ sessionId: id }); }
  if (url.pathname.endsWith('/tracks/new')) {
    if (body.sessionDescription) return ok({ sessionDescription: { type: 'answer', sdp: SDP }, tracks: body.tracks.map((t) => ({ mid: t.mid, trackName: t.trackName })) });
    const mine = sessions.get(sid);
    const tracks = body.tracks.map((t) => { const x = { mid: String(10 + mine.length), trackName: t.trackName, sessionId: t.sessionId }; mine.push(x); return x; });
    return ok({ requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: SDP }, tracks });
  }
  if (url.pathname.endsWith('/tracks/close')) { const gone = body.tracks.map((t) => t.mid); sessions.set(sid, sessions.get(sid).filter((t) => !gone.includes(t.mid))); return ok({}); }
  if (url.pathname.endsWith('/renegotiate')) return ok({});
  if (req.method === 'GET') return ok({ tracks: sessions.get(sid) ?? [] });
  return new Response('no', { status: 404 });
}

async function person({ role = 'member', name, who = 'everyone', ai = 0 } = {}) {
  const id = crypto.randomUUID();
  const k = ++n;
  const token = 'tok-mr' + String(k).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)").bind(id, `mr-${k}@example.test`, name ?? `Person ${k}`, `mrperson${k}`, role, ai),
    w.db.prepare('insert into account_settings (profile_id, who_can_message) values (?1, ?2)').bind(id, who),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name: name ?? `Person ${k}` };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const sql = (q, ...b) => w.db.prepare(q).bind(...b);
const back = (ms) => new Date(Date.now() - ms).toISOString();
const del = (who, path) => w.call(path, { method: 'DELETE', token: who?.token });
const REC = '/meeting-recordings';
const OFFER = { type: 'offer', sdp: SDP };
const MB5 = 5 * 1024 * 1024;
const webm = (size, fill = 7) => { const b = new Uint8Array(size).fill(fill); b.set([0x1a, 0x45, 0xdf, 0xa3]); return b; };
const send = (who, id, n, bytes, last = false) => w.mf.dispatchFetch(`http://data.test${REC}/${id}/parts/${n}${last ? '?last=1' : ''}`, { method: 'POST', headers: { Authorization: `Bearer ${who.token}` }, body: bytes });
const room = (who, m, action, more = {}) => post(who, '/meetings/realtime', { meetingId: m, action, ...more });
const news = async (who, m) => (await room(who, m, 'heartbeat')).body.recording;
const ask = (who, m) => post(who, REC, { meeting: m });
const say = (who, id, agree) => post(who, `${REC}/${id}/answer`, { agree });
const begin = (who, id) => post(who, `${REC}/${id}/start`, { type: 'video/webm' });
const row = (id) => sql('select * from meeting_recordings where id = ?1', id).first();
const canRead = async (who, path) => (await post(who, '/media/can-read', { bucket: 'meeting-recordings', path })).body;
const jobEnv = async () => ({ DB: w.db, MEDIA: await w.mf.getR2Bucket('MEDIA'), MEDIA_BACKUP: await w.mf.getR2Bucket('MEDIA_BACKUP') });
const files = async () => (await (await w.mf.getR2Bucket('MEDIA')).list({ prefix: 'meeting-recordings/' })).objects.map((o) => o.key);

let boss; let host; let ben; let cal; let dee; let space;
async function meeting(...people) {
  const id = (await post(host, '/meetings', { space, title: 'Notes session', description: '', starts_at: null })).body;
  for (const p of people) assert.equal((await room(p, id, 'join')).status, 200);
  return id;
}
/** A recording running, with everyone agreed. */
async function recording(...people) {
  const m = await meeting(host, ...people);
  const id = (await ask(host, m)).body.id;
  for (const p of people) await say(p, id, true);
  assert.equal((await begin(host, id)).status, 200);
  return { m, id };
}

before(async () => {
  w = await startWorker({ bindings: BINDINGS, outbound: fakeOutside, r2: ['MEDIA', 'MEDIA_BACKUP'] });
  await sql('insert or ignore into live_settings (id) values (1)').run();
  await sql("update live_settings set meetings_on = 1, meeting_provider = 'cloudflare_realtime'").run();
  boss = await person({ role: 'super_admin', name: 'Rae Okafor' });
  host = await person({ role: 'moderator', name: 'Hana Whitlock' }); ben = await person({ name: 'Ben Achterberg' }); cal = await person({ name: 'Cal Moreau' }); dee = await person({ name: 'Dee Varga' });
  space = crypto.randomUUID();
  await sql("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'workshops', 'Workshops', 'members', 'group', '2026-01-02')", space).run();
  await setSwitch('realtime_video', true);
});
after(async () => { await w?.mf.dispose(); });

test('registered like every off-to-start switch: seeded off by 0088, in SEEDED_OFF, a feature of Live', async () => {
  const text = readFileSync(root + 'migrations/0088_meeting_recording.sql', 'utf8');
  assert.match(text, /insert or ignore into community_modules \(id, enabled\) values \('meeting_recording', 0\);/);
  assert.ok(!/alter table|drop |delete from|update /i.test(text.replace(/--.*$/gm, '')), 'only adds');
  assert.ok(SEEDED_OFF.has(ID));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === ID);
  assert.deepEqual([entry?.defaultOn, entry?.level, entry?.parent, entry?.gate], [false, 'feature', 'live', 'live']);
  const cat = (await get(boss, '/admin/modules/catalog')).body.modules.find((m) => m.id === ID);
  assert.deepEqual([cat.on, cat.effective], [false, false]);
});

test('switch off or its row missing: nothing can be recorded, and a meeting answers as before', async () => {
  const m = await meeting(host, ben);
  const before = async () => {
    assert.equal((await ask(host, m)).status, 404);
    assert.equal('recording' in (await room(host, m, 'heartbeat')).body, false);
  };
  await before();
  await sql('alter table meeting_recordings rename to recordings_later').run();
  await sql('delete from community_modules where id = ?1', ID).run();
  await before();
  assert.equal((await post(host, `/meetings/${m}/end`)).body, true);
  await sql('alter table recordings_later rename to meeting_recordings').run();
  await setSwitch(ID, true);
});

test('a call between members has no way to be recorded', async () => {
  await setSwitch('messenger_chat_heads', true);
  const call = (await post(ben, '/calls', { to: cal.id, kind: 'video' })).body.call;
  await post(cal, `/calls/${call.id}/answer`, { accept: true });
  await post(ben, '/calls/realtime', { callId: call.id, action: 'join' });
  assert.equal((await ask(ben, call.id)).status, 404);
  assert.equal('recording' in (await post(ben, '/calls/realtime', { callId: call.id, action: 'heartbeat' })).body, false);
  await post(ben, `/calls/${call.id}/end`);
  const code = readFileSync(root + 'src/modules/messengerCalls.js', 'utf8');
  assert.ok(!/meetingRecording|meeting_recording/.test(code), 'the calls never touch the recording code');
});

test('only the host asks; it starts only when everyone here has agreed; everybody is told before the first picture', async () => {
  const m = await meeting(host, ben, cal);
  assert.equal((await ask(ben, m)).status, 403);
  assert.equal((await ask(boss, m)).status, 403, 'the Super Admin isn’t the host either');
  const { id } = (await ask(host, m)).body;
  assert.equal((await ask(host, m)).status, 409, 'one at a time');
  assert.deepEqual(await news(ben, m), { id, status: 'asking', isHost: false, host: 'Hana Whitlock', agreed: false, keepDays: 30 });
  assert.deepEqual((await news(host, m)).waitingFor.sort(), ['Ben Achterberg', 'Cal Moreau']);
  assert.equal((await begin(host, id)).body.code, 'waiting');
  await say(ben, id, true);
  assert.equal((await begin(host, id)).status, 409);
  assert.equal((await say(dee, id, true)).status, 404, 'nobody outside answers');
  assert.equal((await begin(ben, id)).status, 404, 'nor starts it');
  await say(cal, id, true);
  assert.equal((await begin(host, id)).status, 200);
  assert.equal((await news(host, m)).everyoneTold, false);
  await news(ben, m);
  assert.equal((await news(cal, m)).status, 'recording');
  const now = await news(host, m);
  assert.deepEqual([now.everyoneTold, now.people.length], [true, 3]);
  assert.equal((await sql("select count(*) as n from meeting_recording_people where recording_id = ?1 and answer = 'agreed' and answered_at is not null", id).first()).n, 3, 'each answer is stored');
  await post(host, `${REC}/${id}/stop`);
  assert.deepEqual([(await news(ben, m)).status, (await news(ben, m)).reason], ['over', 'stopped']);
});

test('no from one person: nothing is recorded; after three the meeting isn’t asked again', async () => {
  const m = await meeting(host, ben);
  for (let i = 0; i < 3; i++) {
    const { id } = (await ask(host, m)).body;
    await say(ben, id, false);
    assert.deepEqual([(await row(id)).status, (await row(id)).reason], ['none', 'declined']);
    assert.equal((await begin(host, id)).status, 409);
    const told = await news(host, m);
    assert.deepEqual([told.reason, told.wasOn, JSON.stringify(told).includes('Ben')], ['declined', false, false], 'the host isn’t told who');
  }
  assert.equal((await ask(host, m)).status, 409);
});

test('arriving during a recording: agree first, or stay out; a page that was away can’t slip back in', async () => {
  const { m, id } = await recording(ben);
  const door = await room(cal, m, 'join');
  assert.deepEqual([door.status, door.body.needsConsent, door.body.recording.id, door.body.recording.host], [403, true, id, 'Hana Whitlock']);
  for (const [action, more] of [['publish', { offer: OFFER, tracks: [{ mid: '0', trackName: 'video' }] }], ['pull', { tracks: [{ profileId: host.id, trackName: 'video' }] }], ['heartbeat', {}], ['screen-start', { offer: OFFER, mid: '0' }]]) assert.equal((await room(cal, m, action, more)).status, 403);
  await say(cal, id, false);
  assert.equal((await row(id)).status, 'recording', 'no at the door only keeps that person out');
  assert.equal((await room(cal, m, 'join')).status, 403);
  await say(cal, id, true);
  assert.equal((await room(cal, m, 'join')).status, 200);
  await post(host, `/meetings/${m}/end`);
  assert.equal((await row(id)).reason, 'meeting_ended');
  // Away (no check-in) when it started, so nobody waited for them: they are asked when they come back.
  const m2 = await meeting(host, ben, dee);
  await sql('update meeting_rtc set last_beat_at = ?2 where profile_id = ?1', dee.id, back(60_000)).run();
  const second = (await ask(host, m2)).body.id;
  await say(ben, second, true);
  assert.equal((await begin(host, second)).status, 200);
  assert.equal((await room(dee, m2, 'heartbeat')).body.needsConsent, true);
  assert.equal(await sql('select 1 from meeting_rtc where meeting_id = ?1 and profile_id = ?2', m2, dee.id).first(), null, 'and they are disconnected');
});

test('starting and arriving at the same moment: never in it without agreeing', async () => {
  for (let i = 0; i < 6; i++) {
    const m = await meeting(host, ben);
    const { id } = (await ask(host, m)).body;
    await say(ben, id, true);
    const [started, came] = await Promise.all([begin(host, id), room(cal, m, 'join')]);
    assert.ok(!(started.status === 200 && came.status === 200), 'one of the two waits');
    await post(host, `/meetings/${m}/end`);
  }
});

test('changing your mind stops it for everyone; so do the host leaving, going quiet, the time limit and the switch', async () => {
  const stops = {
    withdrew: ({ id }) => say(ben, id, false),
    host_left: ({ m }) => room(host, m, 'leave'),
    limit: ({ id }) => sql('update meeting_recordings set started_at = ?2 where id = ?1', id, back(2 * 3600e3 + 1000)).run(),
    switched_off: () => setSwitch(ID, false),
  };
  for (const [reason, how] of Object.entries(stops)) {
    const r = await recording(ben);
    await how(r);
    await news(ben, r.m);
    assert.deepEqual([(await row(r.id)).status, (await row(r.id)).reason], ['ended', reason]);
    await setSwitch(ID, true);
    await post(host, `/meetings/${r.m}/end`);
  }
  const quiet = await recording(ben);
  await sql('update meeting_rtc set last_beat_at = ?2 where profile_id = ?1', host.id, back(60_000)).run();
  assert.equal((await news(ben, quiet.m)).reason, 'host_left');
});

test('the file: parts in order, kept private, watched by the people who were in it, deleted by its host or the Super Admin', async () => {
  const { m, id } = await recording(ben);
  await news(ben, m); await news(host, m);
  assert.equal((await send(ben, id, 1, webm(MB5))).status, 404, 'only the host’s browser sends');
  assert.equal((await send(host, id, 2, webm(MB5))).status, 409, 'in order');
  assert.equal((await send(host, id, 1, webm(1000))).status, 400, 'only the last part may be short');
  assert.equal((await send(host, id, 1, new Uint8Array(MB5))).status, 415, 'a video');
  assert.equal((await send(host, id, 1, webm(MB5))).status, 200);
  assert.equal((await send(host, id, 1, webm(MB5))).status, 200, 'sent twice, kept once');
  assert.equal((await post(host, `${REC}/${id}/finish`)).status, 409, 'stop first');
  // Cal agreed at the door but never came in before it stopped.
  await room(cal, m, 'join'); await say(cal, id, true);
  await post(host, `${REC}/${id}/stop`);
  assert.equal((await send(host, id, 2, new Uint8Array(2000).fill(9), true)).status, 200);
  assert.deepEqual((await post(host, `${REC}/${id}/finish`)).body, { kept: true });
  const r = await row(id);
  assert.deepEqual([r.status, r.bytes, r.path], ['ready', MB5 + 2000, `${host.id}/${id}.webm`]);
  assert.ok(Math.abs(Date.parse(r.expires_at) - Date.now() - 30 * 86400e3) < 60e3);
  assert.equal((await (await w.mf.getR2Bucket('MEDIA')).head(`meeting-recordings/${r.path}`)).size, MB5 + 2000);
  assert.deepEqual([await canRead(host, r.path), await canRead(ben, r.path), await canRead(cal, r.path), await canRead(dee, r.path), await canRead(boss, r.path)].map((x) => (typeof x === 'object' ? x.allowed : x)), [true, true, false, false, false]);
  assert.deepEqual((await get(ben, REC)).body.map((x) => [x.id, x.title, x.host, x.mine, x.spaceId]), [[id, 'Notes session', 'Hana Whitlock', false, space]]);
  assert.deepEqual((await get(dee, REC)).body, []);
  assert.equal((await get(ben, `${REC}/all`)).status, 403);
  const all = (await get(boss, `${REC}/all`)).body.find((x) => x.id === id);
  assert.deepEqual([all.status, all.host, 'path' in all], ['ready', 'Hana Whitlock', false], 'the Super Admin sees that it exists, not the file');
  assert.equal((await del(ben, `${REC}/${id}`)).status, 404);
  assert.equal((await del(boss, `${REC}/${id}`)).body, true);
  assert.equal(await row(id), null);
  assert.ok(!(await files()).some((k) => k.includes(id)));
  const line = await sql("select actor_id, before from audit_log where summary = 'Deleted a meeting recording: Notes session' order by created_at desc limit 1").first();
  assert.equal(line.actor_id, boss.id);
});

test('a closed browser: what arrived is kept, nothing arrived keeps nothing; old ones go after 30 days; the backup skips them', async () => {
  const some = await recording(ben);
  await send(host, some.id, 1, webm(MB5));
  const none = await (async () => { await post(host, `/meetings/${some.m}/end`); return recording(ben); })();
  await sql('update meeting_rtc set last_beat_at = ?1', back(3600e3)).run();
  await runMeetingRecordings(await jobEnv());
  assert.equal((await row(none.id)).reason, 'host_left');
  await sql("update meeting_recordings set ended_at = ?1 where status = 'ended'", back(3600e3)).run();
  await runMeetingRecordings(await jobEnv());
  assert.deepEqual([(await row(some.id)).status, (await row(none.id)).status], ['ready', 'none']);
  const key = `meeting-recordings/${(await row(some.id)).path}`;
  await runMediaBackup(await jobEnv(), new Date('2026-12-23T07:45:00Z'));
  assert.equal((await (await w.mf.getR2Bucket('MEDIA_BACKUP')).list()).objects.some((o) => o.key.includes('meeting-recordings')), false);
  await sql('update meeting_recordings set expires_at = ?2 where id = ?1', some.id, back(1000)).run();
  assert.equal((await get(host, REC)).body.some((x) => x.id === some.id), false);
  await runMeetingRecordings(await jobEnv());
  assert.equal(await row(some.id), null);
  assert.ok(!(await files()).includes(key));
});

test('the host closes their account: the row goes, and its file within a day; a kept recording and other media stay', async () => {
  await sql('update meeting_rtc set last_beat_at = ?1', back(3600e3)).run();
  const kept = await recording(ben);
  await send(host, kept.id, 1, webm(2000), true); await post(host, `${REC}/${kept.id}/stop`); await post(host, `${REC}/${kept.id}/finish`);
  const leaver = await person({ role: 'moderator', name: 'Ola Brandt' });
  const media = await w.mf.getR2Bucket('MEDIA');
  const theirs = `${leaver.id}/11111111-1111-4111-8111-111111111111.webm`;
  await sql("insert into meeting_recordings (id, host_id, title, status, asked_at, started_at, path, expires_at) values ('11111111-1111-4111-8111-111111111111', ?1, 'Theirs', 'ready', ?2, ?2, ?3, '2999-01-01')", leaver.id, back(3600e3), theirs).run();
  await media.put(`meeting-recordings/${theirs}`, webm(100)); await media.put('post-images/other.webp', new Uint8Array(3));
  await w.db.batch(await eraseStatements({ DB: w.db }, leaver.id));
  assert.equal(await sql('select 1 from meeting_recordings where path = ?1', theirs).first(), null, 'the row went with the account');
  // Today it is left alone; a day later it goes. The clock is moved for the job only.
  await runMeetingRecordings(await jobEnv());
  assert.ok(await media.head(`meeting-recordings/${theirs}`));
  const now = Date.now;
  Date.now = () => now() + 25 * 3600e3;
  try { await runMeetingRecordings(await jobEnv()); } finally { Date.now = now; }
  assert.equal(await media.head(`meeting-recordings/${theirs}`), null);
  assert.ok(await media.head(`meeting-recordings/${(await row(kept.id)).path}`));
  assert.ok(await media.head('post-images/other.webp'));
});
