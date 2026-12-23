// Group calls (MSG-003; migrations/0098_messenger_group_calls.sql). Switch messenger_group_calls starts off; with it off, or
// before the migration has run, one-to-one calls work as before. On: anyone in a call can ring more members into it. Checked
// here: the limit (also when two people add at once), who may be added and that a refusal never tells of a block, who can read
// and join, when it ends, repeated ringing, and that every video feed is counted once.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const ID = 'messenger_group_calls';
const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
const BINDINGS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40) };
let w; let n = 0; let rtcSeq = 0;
/** What each pretend Cloudflare session receives. */
const sessions = new Map();

async function fakeOutside(req) {
  const url = new URL(req.url);
  const body = req.method === 'GET' ? null : await req.json().catch(() => null);
  const ok = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.hostname !== 'rtc.live.cloudflare.com') return new Response('no', { status: 404 });
  const sid = url.pathname.match(/\/sessions\/([^/]+)/)?.[1];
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
  const token = 'tok-gc' + String(k).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)").bind(id, `gc-${k}@example.test`, name ?? `Person ${k}`, `gcperson${k}`, role, ai),
    w.db.prepare('insert into account_settings (profile_id, who_can_message) values (?1, ?2)').bind(id, who),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name: name ?? `Person ${k}` };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const sql = (q, ...b) => w.db.prepare(q).bind(...b);
const setCap = (cap) => sql('update live_settings set meeting_participant_cap = ?1', cap).run();
const block = (a, b) => sql('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)', a.id, b.id).run();
const back = (ms) => new Date(Date.now() - ms).toISOString();
const invite = (who, call, ...people) => post(who, `/calls/${call.id}/invite`, { ids: people.map((p) => p.id) });
const answer = (who, call, accept) => post(who, `/calls/${call.id}/answer`, { accept });
const end = (who, call) => post(who, `/calls/${call.id}/end`);
const room = (who, call, body) => post(who, '/calls/realtime', { callId: call.id, ...body });
const ringOf = async (who) => (await get(who, '/calls/incoming')).body.incoming;
const statusOf = async (call) => (await sql('select status from messenger_calls where id = ?1', call.id).first()).status;
const seenBy = async (who, call) => (await get(who, `/calls/${call.id}`)).body.call;
const names = (call) => call.people.map((p) => `${p.name}:${p.state}`).sort();
const minutes = async () => (await sql('select coalesce(sum(stream_minutes), 0) as m from realtime_usage').first()).m;
const near = (got, want) => assert.ok(Math.abs(got - want) < 0.5, `counted ${got}, expected ${want}`);
/** Every call over and every ring forgotten, so the next test starts clean. */
const clean = () => w.db.batch([sql("update messenger_calls set status = 'ended'"), sql('delete from messenger_call_people'), sql('delete from messenger_call_invites'), sql('delete from messenger_call_rtc'), sql('delete from member_blocks'), sql('delete from realtime_usage')]);
async function liveCall(a, b, kind = 'video') {
  const call = (await post(a, '/calls', { to: b.id, kind })).body.call;
  assert.equal((await answer(b, call, true)).body.call.status, 'accepted');
  return call;
}
async function joinMedia(who, call, tracks = ['audio', 'video']) {
  assert.equal((await room(who, call, { action: 'join' })).status, 200);
  assert.equal((await room(who, call, { action: 'publish', offer: { type: 'offer', sdp: SDP }, tracks: tracks.map((t, i) => ({ mid: String(i), trackName: t })) })).status, 200);
}
const pullAll = async (who, call) => {
  const { peers } = (await room(who, call, { action: 'heartbeat' })).body;
  return (await room(who, call, { action: 'pull', tracks: peers.flatMap((p) => p.tracks.map((trackName) => ({ profileId: p.profileId, trackName }))) })).body.tracks;
};

let boss; let ana; let ben; let cal; let dee; let eli; let fay; let shy; let bot;
before(async () => {
  w = await startWorker({ bindings: BINDINGS, outbound: fakeOutside });
  await sql('insert or ignore into live_settings (id) values (1)').run();
  boss = await person({ role: 'super_admin', name: 'Rae Okafor' });
  ana = await person({ name: 'Ana Lindqvist' }); ben = await person({ name: 'Ben Achterberg' }); cal = await person({ name: 'Cal Moreau' });
  dee = await person({ name: 'Dee Varga' }); eli = await person({ name: 'Eli Sato' }); fay = await person({ name: 'Fay Osei' });
  shy = await person({ name: 'Shy Person', who: 'nobody' });
  bot = await person({ name: 'Guide', ai: 1 });
  await setSwitch('messenger_chat_heads', true);
  await setSwitch('realtime_video', true);
});
after(async () => { await w?.mf.dispose(); });

test('registered like every off-to-start switch: seeded off by 0098, in SEEDED_OFF, a feature of Messages', async () => {
  const text = readFileSync(root + 'migrations/0098_messenger_group_calls.sql', 'utf8');
  assert.match(text, /insert or ignore into community_modules \(id, enabled\) values \('messenger_group_calls', 0\);/);
  assert.ok(!/alter table|drop |delete from|update /i.test(text.replace(/--.*$/gm, '')), 'only adds');
  assert.ok(SEEDED_OFF.has(ID));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === ID);
  assert.deepEqual([entry?.defaultOn, entry?.level, entry?.parent, entry?.gate], [false, 'feature', 'messages', 'messages']);
  const cat = (await get(boss, '/admin/modules/catalog')).body.modules.find((m) => m.id === ID);
  assert.deepEqual([cat.on, cat.effective], [false, false]);
});

test('switch off, or its row missing: nobody can be added, by the Super Admin either, and a one-to-one call reads as before', async () => {
  const call = await liveCall(ana, ben);
  for (const who of [ana, boss]) { const r = await invite(who, call, cal); assert.deepEqual([r.status, r.body.error], [404, 'module_off']); }
  await sql('delete from community_modules where id = ?1', ID).run();
  assert.equal((await invite(ana, call, cal)).status, 404);
  assert.deepEqual(Object.keys(await seenBy(ana, call)).sort(), ['answeredAt', 'createdAt', 'direction', 'endedAt', 'id', 'kind', 'otherAvatar', 'otherHandle', 'otherId', 'otherName', 'status']);
  assert.equal((await sql('select count(*) as n from messenger_call_people').first()).n, 0);
  assert.equal((await end(ben, call)).body.call.status, 'ended');
  // On, but chat heads and calls off: still closed.
  await setSwitch(ID, true);
  await setSwitch('messenger_chat_heads', false);
  assert.equal((await invite(boss, call, cal)).status, 404);
  await setSwitch('messenger_chat_heads', true);
});

test('adding people: rung with who is calling and who is in it; accept, decline and a miss; the call goes on', async () => {
  await clean();
  const call = await liveCall(ana, ben, 'voice');
  const plain = await seenBy(ana, call);
  assert.deepEqual([plain.maxPeople, plain.people], [10, undefined], 'still one-to-one');
  const added = await invite(ben, call, cal, dee, eli);
  assert.deepEqual([added.status, added.body.notAdded], [200, []]);
  assert.deepEqual(names(added.body.call), ['Ana Lindqvist:in', 'Ben Achterberg:in', 'Cal Moreau:ringing', 'Dee Varga:ringing', 'Eli Sato:ringing']);
  const ring = await ringOf(cal);
  assert.deepEqual([ring.id, ring.status, ring.direction, ring.otherName, ring.kind, ring.people.filter((p) => p.state === 'in').length], [call.id, 'ringing', 'incoming', 'Ben Achterberg', 'voice', 2]);
  assert.equal((await room(cal, call, { action: 'join' })).status, 404, 'no sound or picture while only being rung');
  assert.equal((await invite(cal, call, fay)).status, 404, 'someone being rung cannot add people');

  assert.equal((await answer(cal, call, true)).body.call.status, 'accepted');
  const no = (await answer(dee, call, false)).body.call;
  assert.deepEqual([no.status, no.people], ['declined', []], 'someone who declined is told only that');
  await sql('update messenger_call_people set rung_at = ?2 where profile_id = ?1', eli.id, back(60_000)).run();
  assert.equal(await ringOf(eli), null, 'missed after 45 seconds');
  assert.deepEqual(names(await seenBy(ana, call)), ['Ana Lindqvist:in', 'Ben Achterberg:in', 'Cal Moreau:in']);
  assert.equal(await statusOf(call), 'accepted', 'the call went on');
  assert.equal((await invite(cal, call, fay)).body.call.people.length, 4, 'anyone in the call can add people');
  assert.equal((await post(fay, '/calls', { to: dee.id, kind: 'voice' })).status, 409, 'one call at a time');
  assert.equal((await post(dee, '/calls', { to: cal.id, kind: 'voice' })).body.busy, true);
});

test('who can read and join: only people in it or being rung, not the Super Admin; leaving or declining ends access until rung again', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  await invite(ana, call, cal, dee);
  await answer(cal, call, true);
  await answer(dee, call, false);
  for (const who of [boss, eli, dee]) {
    assert.equal((await get(who, `/calls/${call.id}`)).status, 404);
    for (const action of ['join', 'heartbeat', 'pull']) assert.equal((await room(who, call, { action })).status, 404);
    assert.equal((await end(who, call)).status, 404);
    assert.equal((await answer(who, call, true)).status, 404);
    assert.equal((await invite(who, call, fay)).status, 404);
  }
  for (const p of [ana, ben, cal]) await joinMedia(p, call);
  assert.equal((await pullAll(cal, call)).length, 4, 'two people, sound and picture each');
  const session = (await sql('select receive_session as s from messenger_call_rtc where profile_id = ?1', cal.id).first()).s;
  assert.equal(sessions.get(session).length, 4);
  const left = (await end(cal, call)).body.call;
  assert.deepEqual([left.status, left.people], ['ended', []]);
  assert.equal(sessions.get(session).length, 0, 'sound and picture closed at Cloudflare too, not only in their browser');
  assert.equal((await get(cal, `/calls/${call.id}`)).status, 404);
  const gone = await room(cal, call, { action: 'heartbeat' });
  assert.deepEqual([gone.status, gone.body.ended], [404, true]);
  assert.equal((await room(cal, call, { action: 'join' })).status, 404, 'cannot come back alone');
  assert.deepEqual((await room(ana, call, { action: 'heartbeat' })).body.peers.map((p) => p.name), ['Ben Achterberg']);
  await sql('update messenger_call_invites set created_at = ?1', back(180_000)).run();
  assert.deepEqual((await invite(ben, call, cal)).body.notAdded, []);
  assert.equal((await answer(cal, call, true)).body.call.status, 'accepted', 'rung again');
});

test('it ends when fewer than two are left and nobody is being rung', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  await invite(ana, call, cal);
  await end(ben, call);
  assert.equal(await statusOf(call), 'accepted', 'one person, and one still being rung');
  await answer(cal, call, false);
  assert.equal(await statusOf(call), 'ended');
  assert.equal((await seenBy(ana, call)).status, 'ended', 'the last person sees that it ended');
  assert.equal((await sql('select count(*) as n from messenger_call_rtc').first()).n, 0);

  // The caller hangs up while everyone is still being rung: over for all of them.
  const two = (await post(ana, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  assert.equal((await invite(ben, two, cal)).status, 404, 'the person being called cannot add people');
  await sql('delete from messenger_call_invites').run();
  assert.equal((await invite(ana, two, cal)).body.call.status, 'ringing');
  assert.equal((await end(ana, two)).status, 200);
  assert.equal(await statusOf(two), 'cancelled');
  assert.equal(await ringOf(ben), null); assert.equal(await ringOf(cal), null);

  // The first person called declines; the one added later answers.
  const three = (await post(ana, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  await invite(ana, three, dee);
  assert.equal((await answer(ben, three, false)).body.call.status, 'declined');
  assert.equal(await statusOf(three), 'ringing');
  assert.equal((await answer(dee, three, true)).body.call.status, 'accepted');
  // A browser closed without hanging up: out after 90 quiet seconds, and with it the call.
  await joinMedia(ana, three); await joinMedia(dee, three);
  await w.db.batch([sql('update messenger_calls set answered_at = ?2 where id = ?1', three.id, back(200_000)), sql('update messenger_call_people set joined_at = ?2 where call_id = ?1', three.id, back(200_000)),
    sql('update messenger_call_rtc set last_beat_at = ?2 where profile_id = ?1', dee.id, back(100_000))]);
  assert.equal((await seenBy(ana, three)).status, 'ended');

  // Nobody answers at all: missed.
  const four = (await post(ana, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  await invite(ana, four, eli);
  await sql('update messenger_call_people set rung_at = ?2 where call_id = ?1', four.id, back(60_000)).run();
  assert.equal((await seenBy(ana, four)).status, 'missed');
});

test('every reason someone can\'t be added reads the same, so a block is never told', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  // Cal blocked Ben (not Ana, who adds); Ben blocked Dee; Eli is on another call; Shy takes no messages; a guide; deleted; trashed; nobody.
  await block(cal, ben); await block(ben, dee);
  await liveCall(eli, fay);
  const deleted = await person({ name: 'Gone' }); const trashed = await person({ name: 'Trashed' });
  await w.db.batch([sql("update profiles set deleted_at = '2026-01-01T00:00:00Z' where id = ?1", deleted.id), sql("update profiles set trashed_at = '2026-01-01T00:00:00Z' where id = ?1", trashed.id)]);
  const answers = [];
  for (const p of [cal, dee, eli, shy, bot, deleted, trashed, { id: crypto.randomUUID() }]) {
    const r = await invite(ana, call, p);
    assert.deepEqual(r.body.notAdded, [p.id]);
    assert.equal(r.body.call.people, undefined, 'still a one-to-one call');
    answers.push(JSON.stringify([r.status, { ...r.body, notAdded: 1, call: null }]));
  }
  assert.equal(new Set(answers).size, 1);
  assert.equal(await ringOf(cal), null);
  // Some can be added and some can't: the ones who can are rung.
  const gil = await person({ name: 'Gil Novak' });
  const mix = await invite(ana, call, gil, cal);
  assert.deepEqual([mix.body.notAdded, names(mix.body.call)], [[cal.id], ['Ana Lindqvist:in', 'Ben Achterberg:in', 'Gil Novak:ringing']]);
  // A block placed while it rings: the ring goes away and can't be accepted.
  await block(gil, ben);
  assert.equal(await ringOf(gil), null);
  assert.equal((await answer(gil, call, true)).status, 403);
});

test('the limit is the Meetings one, the caller included, also when two people add at once', async () => {
  await clean();
  await setCap(4);
  const call = await liveCall(ana, ben);
  const over = await invite(ana, call, cal, dee, eli);
  assert.deepEqual([over.status, over.body.full, over.body.maxPeople], [409, true, 4]);
  const both = await Promise.all([invite(ana, call, cal, dee), invite(ben, call, eli, fay)]);
  assert.equal((await seenBy(ana, call)).people.length, 4, JSON.stringify(both.map((b) => [b.status, b.body.notAdded])));
  assert.equal((await invite(ana, call, await person())).status, 409);
  await setCap(10);
});

test('repeated ringing is held back: not again for two minutes, three times a call, and hourly limits', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  const again = async () => { const r = await invite(ana, call, cal); if (!r.body.notAdded.length) await answer(cal, call, false); return r.body.notAdded.length === 0; };
  assert.equal(await again(), true);
  assert.equal(await again(), false, 'straight after they declined');
  for (const want of [true, true, false]) { await sql('update messenger_call_invites set created_at = ?1', back(150_000)).run(); assert.equal(await again(), want); }
  const other = (await sql('select id from messenger_calls where id <> ?1 limit 1', call.id).first()).id;
  const past = (from, to, ms) => sql('insert into messenger_call_invites (id, call_id, inviter_id, invitee_id, created_at) values (?1, ?2, ?3, ?4, ?5)', crypto.randomUUID(), other, from.id, to.id, back(ms)).run();
  for (let i = 0; i < 5; i++) await past(ana, dee, 600_000);
  assert.equal((await invite(ana, call, dee)).body.notAdded.length, 1, 'five rings in an hour from one person');
  assert.equal((await invite(ben, call, dee)).body.notAdded.length, 0, 'someone else still can');
  for (let i = 0; i < 60; i++) await past(ana, bot, 60_000);
  assert.equal((await invite(ana, call, eli)).status, 429);
});

test('sound, picture and usage with three people: everyone gets everyone, and each picture counts once for each person', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  await invite(ana, call, cal); await answer(cal, call, true);
  for (const p of [ana, ben, cal]) await joinMedia(p, call);
  for (const p of [ana, ben, cal]) {
    const others = [ana, ben, cal].filter((x) => x !== p).map((x) => x.id);
    assert.deepEqual((await pullAll(p, call)).map((t) => `${t.profileId}/${t.trackName}`).sort(), others.flatMap((o) => [`${o}/audio`, `${o}/video`]).sort());
  }
  assert.deepEqual((await room(ana, call, { action: 'pull', tracks: [{ profileId: dee.id, trackName: 'video' }] })).body.tracks, [], 'nobody outside the call');
  await room(cal, call, { action: 'heartbeat', muted: true, cameraOff: true });
  const seen = (await room(ana, call, { action: 'heartbeat' })).body.peers.find((p) => p.profileId === cal.id);
  assert.deepEqual([seen.muted, seen.cameraOff], [true, true]);
  assert.equal((await seenBy(ana, call)).people.find((p) => p.id === cal.id).muted, true);

  // Ten minutes, three people receiving two pictures each: 60 stream minutes, however many of them report at once.
  await sql('delete from realtime_usage').run();
  await sql('update messenger_call_rtc set last_usage_at = ?1', back(600_000)).run();
  await Promise.all([ana, ben, cal, ana, ben, cal].map((p) => room(p, call, { action: 'heartbeat' })));
  near(await minutes(), 60);

  // Leaving counts what that person received up to then: two pictures for five minutes.
  await sql('update messenger_call_rtc set last_usage_at = ?2 where profile_id = ?1', cal.id, back(300_000)).run();
  await end(cal, call);
  near(await minutes(), 70);
  // A browser that went quiet stops receiving.
  await sql('update messenger_call_rtc set last_beat_at = ?2 where profile_id = ?1', ben.id, back(60_000)).run();
  await room(ana, call, { action: 'heartbeat' });
  assert.equal((await sql('select receiving_video as v from messenger_call_rtc where profile_id = ?1', ben.id).first()).v, '[]');
  // At the monthly limit nobody can be added, and the people in the call are told.
  await sql('update live_settings set realtime_monthly_gb_cap = 0').run();
  assert.equal((await invite(ana, call, dee)).body.atCap, true);
  assert.equal((await room(ana, call, { action: 'heartbeat' })).body.atCap, true);
  await sql('update live_settings set realtime_monthly_gb_cap = 800').run();
});

test('switched off during a group call: nobody new, rings stop, and the people in it can finish', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  await invite(ana, call, cal, dee); await answer(cal, call, true);
  await setSwitch(ID, false);
  assert.equal(await ringOf(dee), null);
  assert.equal((await answer(dee, call, true)).status, 403);
  assert.equal((await invite(ana, call, eli)).status, 404);
  assert.equal((await seenBy(cal, call)).status, 'accepted');
  assert.equal((await end(cal, call)).status, 200);
  await setSwitch(ID, true);
});

test('before migration 0098 has run, one-to-one calls work and adding people is closed', async () => {
  const main = w;
  const early = await startWorker({ bindings: BINDINGS, outbound: fakeOutside });
  try {
    w = early;
    await w.db.batch([sql('drop table messenger_call_invites'), sql('drop table messenger_call_people'), sql('delete from community_modules where id = ?1', ID), sql('insert or ignore into live_settings (id) values (1)')]);
    await setSwitch('messenger_chat_heads', true); await setSwitch('realtime_video', true);
    const [x, y, z] = [await person(), await person(), await person()];
    const call = await liveCall(x, y);
    await joinMedia(x, call); await joinMedia(y, call);
    assert.equal((await room(x, call, { action: 'heartbeat' })).body.peers.length, 1);
    assert.equal((await invite(x, call, z)).status, 404);
    await setSwitch(ID, true);
    assert.equal((await invite(x, call, z)).status, 404, 'switched on by hand before the migration');
    assert.equal((await end(y, call)).body.call.status, 'ended');
  } finally { w = main; await early.mf.dispose(); }
});
