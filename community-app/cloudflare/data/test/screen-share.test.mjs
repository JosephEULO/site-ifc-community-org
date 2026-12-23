// Sharing a screen in a call or a meeting (MSG-005; migrations/0089_screen_shares.sql). Switch messenger_screen_share starts off;
// with it off, or before the migration has run, calls answer as before. On: one person at a time, also when two press
// together; only people in the room can start, see or connect to it; it ends when they stop, leave, connect again or go
// quiet, or the switch goes off; and everyone receiving it counts as receiving one more picture.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const ID = 'messenger_screen_share';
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
  const token = 'tok-ss' + String(k).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai) values (?1, ?2, ?3, ?4, ?5, '', ?6)").bind(id, `ss-${k}@example.test`, name ?? `Person ${k}`, `ssperson${k}`, role, ai),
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
const answer = (who, call, accept) => post(who, `/calls/${call.id}/answer`, { accept });
const room = (who, call, body) => (call.space ? post(who, '/meetings/realtime', { meetingId: call.id, ...body }) : post(who, '/calls/realtime', { callId: call.id, ...body }));
const OFFER = { type: 'offer', sdp: SDP };
const share = (who, call) => room(who, call, { action: 'screen-start', offer: OFFER, mid: '0' });
const stop = (who, call) => room(who, call, { action: 'screen-stop' });
const beat = async (who, call) => (await room(who, call, { action: 'heartbeat' })).body;
const watch = async (who, call, from) => (await room(who, call, { action: 'pull', tracks: [{ profileId: from.id, trackName: 'screen' }] })).body.tracks ?? null;
const minutes = async () => (await sql('select coalesce(sum(stream_minutes), 0) as m from realtime_usage').first()).m;
const near = (got, want) => assert.ok(Math.abs(got - want) < 0.5, `counted ${got}, expected ${want}`);
const clean = () => w.db.batch([sql("update messenger_calls set status = 'ended'"), sql('delete from messenger_call_people'), sql('delete from messenger_call_rtc'), sql('delete from realtime_usage')]);
async function join(who, call) {
  assert.equal((await room(who, call, { action: 'join' })).status, 200);
  assert.equal((await room(who, call, { action: 'publish', offer: OFFER, tracks: [{ mid: '0', trackName: 'audio' }, { mid: '1', trackName: 'video' }] })).status, 200);
}
async function liveCall(a, b, kind = 'video') {
  const call = (await post(a, '/calls', { to: b.id, kind })).body.call;
  assert.equal((await answer(b, call, true)).body.call.status, 'accepted');
  await join(a, call); await join(b, call);
  return call;
}

let boss; let ana; let ben; let cal; let dee;
before(async () => {
  w = await startWorker({ bindings: BINDINGS, outbound: fakeOutside });
  await sql('insert or ignore into live_settings (id) values (1)').run();
  boss = await person({ role: 'super_admin', name: 'Rae Okafor' });
  ana = await person({ name: 'Ana Lindqvist' }); ben = await person({ name: 'Ben Achterberg' }); cal = await person({ name: 'Cal Moreau' }); dee = await person({ name: 'Dee Varga' });
  for (const id of ['messenger_chat_heads', 'messenger_group_calls', 'realtime_video']) await setSwitch(id, true);
});
after(async () => { await w?.mf.dispose(); });

test('registered like every off-to-start switch: seeded off by 0089, in SEEDED_OFF, a feature of Messages', async () => {
  const text = readFileSync(root + 'migrations/0089_screen_shares.sql', 'utf8');
  assert.match(text, /insert or ignore into community_modules \(id, enabled\) values \('messenger_screen_share', 0\);/);
  assert.ok(!/alter table|drop |delete from|update /i.test(text.replace(/--.*$/gm, '')), 'only adds');
  assert.ok(SEEDED_OFF.has(ID));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === ID);
  assert.deepEqual([entry?.defaultOn, entry?.level, entry?.parent, entry?.gate], [false, 'feature', 'messages', 'messages']);
  const cat = (await get(boss, '/admin/modules/catalog')).body.modules.find((m) => m.id === ID);
  assert.deepEqual([cat.on, cat.effective], [false, false]);
});

test('switch off, its row missing, or the table not there yet: no sharing, and a call answers as before', async () => {
  const call = await liveCall(ana, ben);
  const before = async () => {
    assert.deepEqual([(await share(ana, call)).status, (await stop(ana, call)).status], [404, 200]);
    assert.deepEqual(Object.keys(await beat(ben, call)).sort(), ['atCap', 'peers']);
    assert.deepEqual(await watch(ben, call, ana), []);
  };
  await before();
  await sql('alter table screen_shares rename to screen_shares_later').run();
  await sql('delete from community_modules where id = ?1', ID).run();
  await before();
  assert.equal((await room(ana, call, { action: 'leave' })).status, 200);
  await sql('alter table screen_shares_later rename to screen_shares').run();
  await setSwitch(ID, true);
});

test('one-to-one: the other person is told, receives it, and it counts as one more picture; Stop ends it', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  assert.equal((await beat(ben, call)).screen, null);
  const started = await share(ana, call);
  assert.equal(started.status, 200);
  assert.deepEqual([started.body.sessionDescription.type, typeof started.body.shareId], ['answer', 'string']);
  const told = await beat(ben, call);
  assert.deepEqual(told.screen, { id: started.body.shareId, profileId: ana.id, name: 'Ana Lindqvist' });
  assert.deepEqual(told.peers[0].tracks, ['audio', 'video'], 'an older page, which knows no screens, is asked nothing new');
  assert.equal((await beat(ana, call)).screen.id, started.body.shareId);
  assert.deepEqual((await room(ben, call, { action: 'pull', tracks: [{ profileId: ana.id, trackName: 'video' }, { profileId: ana.id, trackName: 'audio' }, { profileId: ana.id, trackName: 'screen' }] })).body.tracks.map((t) => [t.trackName, t.profileId]), [['video', ana.id], ['audio', ana.id], ['screen', ana.id]]);
  assert.deepEqual(await watch(ana, call, ana), [], 'never your own');
  await sql('delete from realtime_usage').run();
  await sql('update messenger_call_rtc set last_usage_at = ?1', back(600_000)).run();
  await beat(ben, call);
  near(await minutes(), 20);
  assert.equal((await stop(ben, call)).status, 200);
  assert.ok((await beat(ben, call)).screen, 'only the person sharing can stop it');
  await stop(ana, call);
  assert.equal((await beat(ben, call)).screen, null);
  assert.deepEqual(await watch(ben, call, ana), []);
  assert.equal((await sql('select count(*) as n from screen_shares').first()).n, 0, 'nothing is kept');
});

test('one at a time, also when two press together; free again when they leave, connect again or go quiet', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  const both = await Promise.all([share(ana, call), share(ben, call)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(both.find((r) => r.status === 409).body.code, 'busy');
  const [has, hasNot] = both[0].status === 200 ? [ana, ben] : [ben, ana];
  assert.equal((await share(hasNot, call)).status, 409);
  await room(has, call, { action: 'join' });
  assert.equal((await beat(hasNot, call)).screen, null, 'connecting again ends it');
  assert.equal((await share(has, call)).status, 200);
  await sql('update messenger_call_rtc set last_beat_at = ?2 where profile_id = ?1', has.id, back(60_000)).run();
  assert.equal((await beat(hasNot, call)).screen, null, 'gone quiet');
  assert.equal((await share(hasNot, call)).status, 200, 'and the place is free');
  await room(hasNot, call, { action: 'leave' });
  await join(has, call);
  assert.equal((await beat(has, call)).screen, null, 'left');
  // A start Cloudflare refuses gives the place back.
  broken = true;
  assert.equal((await share(has, call)).status, 502);
  broken = false;
  assert.equal((await sql('select count(*) as n from screen_shares').first()).n, 0);
  for (const bad of [{ offer: { type: 'answer', sdp: SDP }, mid: '0' }, { offer: OFFER }, { offer: OFFER, mid: '../x' }]) assert.equal((await room(has, call, { action: 'screen-start', ...bad })).status, 400);
});

test('a group: only the people in it; nobody outside, ringing or gone, nor the Super Admin', async () => {
  await clean();
  const call = await liveCall(ana, ben);
  await post(ana, `/calls/${call.id}/invite`, { ids: [cal.id] });
  await share(ana, call);
  for (const who of [cal, dee, boss]) {
    assert.equal((await share(who, call)).status, 404);
    assert.equal(await watch(who, call, ana), null);
    assert.equal((await beat(who, call)).screen, undefined);
  }
  await answer(cal, call, true); await join(cal, call);
  assert.equal((await beat(cal, call)).screen.profileId, ana.id);
  assert.equal((await watch(cal, call, ana)).length, 1);
  assert.deepEqual(await watch(cal, call, ben), [], 'only who is really sharing');
  await post(ana, `/calls/${call.id}/end`);
  assert.equal((await beat(cal, call)).screen, null, 'the person sharing hung up');
  assert.equal((await share(ben, call)).status, 200);
  await setSwitch(ID, false);
  assert.equal((await beat(cal, call)).screen, undefined, 'switched off while someone shares');
  await setSwitch(ID, true);
  await sql('update live_settings set realtime_monthly_gb_cap = 0').run();
  const full = await share(cal, call);
  assert.deepEqual([full.status, full.body.atCap], [403, true]);
  await sql('update live_settings set realtime_monthly_gb_cap = 800').run();
  await clean();
  const voice = await liveCall(ana, ben, 'voice');
  assert.equal((await share(ana, voice)).status, 400, 'video calls only');
});

test('a meeting on Cloudflare Realtime: the same rules, by the meeting’s own places', async () => {
  const space = crypto.randomUUID();
  await sql("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'screens', 'Screens Room', 'members', 'group', '2026-01-02')", space).run();
  await sql("update live_settings set meetings_on = 1, meeting_provider = 'cloudflare_realtime'").run();
  const made = await post(boss, '/meetings', { space, title: 'Notes session', description: '', starts_at: null });
  const meeting = { id: made.body, space };
  assert.equal((await share(ana, meeting)).status, 409, 'join first');
  for (const p of [ana, ben]) await join(p, meeting);
  assert.equal((await share(ana, meeting)).status, 200);
  assert.equal((await share(ben, meeting)).body.code, 'busy');
  assert.equal((await beat(ben, meeting)).screen.name, 'Ana Lindqvist');
  assert.equal((await watch(ben, meeting, ana)).length, 1);
  assert.equal(JSON.parse((await sql('select receiving_video as v from meeting_rtc where profile_id = ?1', ben.id).first()).v).length, 1, 'counted as a picture');
  await room(ana, meeting, { action: 'leave' });
  assert.equal((await beat(ben, meeting)).screen, null);
  assert.equal((await share(ben, meeting)).status, 200);
  await stop(ben, meeting);
  await setSwitch(ID, false);
  assert.deepEqual([(await share(ben, meeting)).status, 'screen' in (await beat(ben, meeting))], [404, false]);
});
