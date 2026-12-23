// Piece 8 on the data service: Live sessions, their chat, Meetings, and the live-pass, realtime-room and stream-video
// Edge Functions. Each test names the Supabase function, row rule or trigger it checks against. Outside services
// (Cloudflare Stream, Cloudflare Realtime) are answered by a stand-in; nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { forgetLiveStatements, liveLink, otherLiveLink } from '../src/modules/live.js';

const LOUNGE = '44444444-4444-4444-8444-000000000001';
const CREW = '44444444-4444-4444-8444-000000000002';
const SECRET = '44444444-4444-4444-8444-000000000003';
const ACCOUNT = 'a'.repeat(32);
const CUSTOMER = 'abc123xyz';
const INPUT_UID = 'b'.repeat(32);
const UPLOAD_UID = 'c'.repeat(32);
const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';

let w; let bare;
let n = 0;
const outside = [];
let rtcSeq = 0;

async function person(wk, { name = 'Test Person', handle, role = 'member', tier = 'community', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'liv' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'lv' + n;
  await wk.db.batch([
    wk.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, '', tier),
    wk.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    wk.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await wk.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await wk.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}, wk = w) => wk.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path, wk = w) => wk.call(path, { token: who?.token });
const errs = (r) => r.body?.errors ?? [];
// An upsert, not "insert or replace", which would delete the row and the module_access rule hanging off it.
const setModule = (wk, id, on) => wk.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const setLive = (wk, cols) => wk.db.prepare(`update live_settings set ${Object.keys(cols).map((k, i) => `${k} = ?${i + 1}`).join(', ')}`).bind(...Object.values(cols)).run();
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary like ?1 order by id').bind(summary).all()).results;

/** The stand-in for Cloudflare's APIs. */
async function fakeOutside(req) {
  const url = new URL(req.url);
  outside.push(`${req.method} ${url.hostname}${url.pathname}`);
  const ok = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.hostname === 'api.cloudflare.com') {
    if (url.pathname.endsWith('/stream/live_inputs') && req.method === 'POST') {
      return ok({ success: true, result: { uid: INPUT_UID, webRTC: { url: `https://customer-${CUSTOMER}.cloudflarestream.com/${'k'.repeat(32)}/webRTC/publish` } } });
    }
    if (url.pathname.includes('/stream/live_inputs/')) return ok({ success: true, result: { uid: INPUT_UID, webRTC: { url: `https://customer-${CUSTOMER}.cloudflarestream.com/${'k'.repeat(32)}/webRTC/publish` } } });
    if (url.pathname.endsWith('/stream/direct_upload')) return ok({ success: true, result: { uid: UPLOAD_UID, uploadURL: 'https://upload.videodelivery.net/one-time' } });
    if (url.pathname.includes('/captions/')) return ok({ success: true });
  }
  if (url.hostname === 'rtc.live.cloudflare.com') {
    if (url.pathname.endsWith('/sessions/new')) return ok({ sessionId: 'sess' + String(++rtcSeq).padStart(8, '0') });
    if (url.pathname.endsWith('/tracks/new')) {
      const b = await req.json();
      if (b.sessionDescription) return ok({ sessionDescription: { type: 'answer', sdp: SDP }, tracks: b.tracks.map((t) => ({ mid: t.mid, trackName: t.trackName })) });
      return ok({ requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: SDP }, tracks: b.tracks.map((t, i) => ({ mid: String(10 + i), trackName: t.trackName, sessionId: t.sessionId })) });
    }
    if (url.pathname.endsWith('/renegotiate') || url.pathname.endsWith('/tracks/close')) return ok({});
  }
  return new Response('no', { status: 404 });
}

let admin; let mod; let host; let ana; let ben; let low; let guide; let quiet; let outsider;

before(async () => {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789',
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_STREAM_API_TOKEN: 'stream-token', CLOUDFLARE_STREAM_KEY_ID: 'key-1', CLOUDFLARE_STREAM_KEY_JWK: jwk, CLOUDFLARE_STREAM_CUSTOMER_CODE: CUSTOMER,
      AGORA_APP_ID: 'd'.repeat(32), AGORA_APP_CERTIFICATE: 'e'.repeat(32),
      ZOOM_VIDEO_SDK_KEY: 'zoomvideokey00001', ZOOM_VIDEO_SDK_SECRET: 'zoomvideosecret0000000001',
      CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40),
    },
    outbound: fakeOutside,
  });
  bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, outbound: fakeOutside });
  for (const wk of [w, bare]) {
    await wk.db.batch([
      wk.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'members', 'lounge', '2026-01-01')").bind(LOUNGE),
      wk.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'members', 'group', '2026-01-02')").bind(CREW),
      wk.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'secret', 'Secret Room', 'private', 'group', '2026-01-03')").bind(SECRET),
      wk.db.prepare("insert or ignore into resource_categories (id, label) values ('live-replays', 'Live replays')"),
      wk.db.prepare('insert or ignore into live_settings (id) values (1)'),
    ]);
  }
  admin = await person(w, { name: 'Ada Admin', handle: 'adaadmin', role: 'super_admin' });
  mod = await person(w, { name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  host = await person(w, { name: 'Hal Host', handle: 'halhost', tier: 'storyteller' });
  ana = await person(w, { name: 'Ana Reyes', handle: 'anareyes', tier: 'storyteller' });
  ben = await person(w, { name: 'Ben Ito', handle: 'benito', tier: 'storyteller' });
  low = await person(w, { name: 'Lou Low', handle: 'loulow' });
  guide = await person(w, { name: 'Guide', handle: 'guidebot', tier: 'studio', extra: { is_ai: 1 } });
  quiet = await person(w, { name: 'Quinn Quiet', handle: 'quinnq', tier: 'storyteller', settings: { notify_live: 0 } });
  outsider = await person(w, { name: 'Oz Outside', handle: 'ozout', tier: 'storyteller' });
  await w.db.batch([
    w.db.prepare('insert into guide_settings (id, guide_profile_id) values (1, ?1)').bind(admin.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(CREW, host.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(SECRET, host.id),
    ...[host, ana, ben, low, guide, quiet].map((p) => w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(CREW, p.id)),
    ...[host, ana].map((p) => w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(SECRET, p.id)),
    // Live's tier rule: Storyteller and up may watch and take part.
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('live', 1)"),
    w.db.prepare(`insert into module_access (module_id, rule) values ('live', '{"kind":"min","tier":"storyteller","below":"view"}')`),
  ]);
});
after(async () => { await w?.mf.dispose(); await bare?.mf.dispose(); });

test('links: the fixed list of sites and the Other rule (private.live_link, private.other_live_link)', () => {
  assert.deepEqual(liveLink('https://youtu.be/dQw4w9WgXcQ?t=3'), ['embed', 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  assert.deepEqual(liveLink(' https://www.twitch.tv/SomeChannel '), ['embed', 'twitch', 'https://www.twitch.tv/somechannel']);
  assert.equal(liveLink('https://www.twitch.tv/directory'), null);
  assert.deepEqual(liveLink('https://us02web.zoom.us/j/12345678901?pwd=abc.DEF'), ['join', 'zoom', 'https://us02web.zoom.us/j/12345678901?pwd=abc.DEF']);
  assert.deepEqual(liveLink('https://meet.google.com/ABC-defg-hij'), ['join', 'meet', 'https://meet.google.com/abc-defg-hij']);
  assert.equal(liveLink('https://user@youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.deepEqual(otherLiveLink('https://cdn.example.org/live/stream.m3u8?x=1'), ['embed', 'hls', 'https://cdn.example.org/live/stream.m3u8?x=1']);
  assert.deepEqual(otherLiveLink('https://example.org/watch'), ['join', 'other', 'https://example.org/watch']);
  assert.equal(otherLiveLink('http://example.org/watch'), null);
});

test('who may watch and go live (public.live_access, can_go_live)', async () => {
  const visitor = (await get(null, `/live/access?space=${CREW}`)).body;
  assert.deepEqual(visitor, { watch: false, goLive: false, goLiveCamera: false, cameraConnected: false, cameraAtCap: false, cameraProvider: 'cloudflare_stream', cameraMinutesLeft: 10000 });
  assert.equal((await get(host, `/live/access?space=${CREW}`)).body.goLive, true, 'a Space moderator goes live in their Space');
  assert.equal((await get(host, `/live/access?space=${LOUNGE}`)).body.goLive, false);
  assert.equal((await get(ana, `/live/access?space=${CREW}`)).body.goLive, false);
  assert.equal((await get(ana, `/live/access?space=${CREW}`)).body.watch, true);
  assert.equal((await get(low, `/live/access?space=${CREW}`)).body.watch, false, 'below Live’s tier');
  await setLive(w, { camera_hosts: 'super_admin' });
  assert.equal((await get(host, `/live/access?space=${CREW}`)).body.goLiveCamera, false, 'camera hosts: only the Super Admin');
  assert.equal((await get(admin, `/live/access?space=${CREW}`)).body.goLiveCamera, true);
  await setLive(w, { camera_hosts: 'same_as_embedded' });
});

test('Live settings and usage: the Super Admin only, checked, audited (live_usage, save_live_settings)', async () => {
  assert.deepEqual(errs(await get(ana, '/live/usage')), ['Only the Super Admin sees Live settings.']);
  assert.deepEqual(errs(await post(ana, '/live/settings', { settings: { cameraOn: true } })), ['Only the Super Admin changes Live settings.']);
  assert.deepEqual(errs(await post(null, '/live/settings', { settings: {} })), ['Only the Super Admin changes Live settings.']);
  assert.equal((await post(admin, '/live/settings', { settings: { warnAtPercent: 0 } })).status, 400, 'the table’s checks');
  const r = await post(admin, '/live/settings', { settings: { realtimeMonthlyGbCap: 5000, meetingParticipantCap: 3, replayRetentionDays: 30 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.realtime_monthly_gb_cap, 1000, 'never past the free 1,000 GB');
  assert.equal(r.body.settings.meeting_participant_cap, 3);
  assert.equal(r.body.settings.camera_on, false);
  assert.equal(r.body.minutesThisMonth, 0);
  const [line] = await audits('Changed Live settings');
  assert.equal(line.area, 'live');
  assert.equal(JSON.parse(line.before).meeting_participant_cap, 10);
  assert.equal(JSON.parse(line.after).meeting_participant_cap, 3);
  const cleared = await post(admin, '/live/settings', { settings: { replayRetentionDays: null } });
  assert.equal(cleared.body.settings.replay_retention_days, null, 'replayRetentionDays: null keeps every replay');
});

let session;
test('going live: the checks, the link, "Live now" and the audit line (start_live_session)', async () => {
  const start = (who, body) => post(who, '/live/sessions', { space: CREW, kind: 'link', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Table read', description: '  Act one  ', ...body });
  assert.deepEqual(errs(await start(null)), ['Sign in to go live.']);
  assert.deepEqual(errs(await start(host, { kind: 'stream' })), ['Choose a link or the camera.']);
  assert.deepEqual(errs(await start(ana)), ['Only the Super Admin, community moderators and this Space\'s moderators can go live here.']);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.deepEqual(errs(await start(guide)), ['Sign in to go live.']);
  assert.deepEqual(errs(await start(host, { title: 'ab' })), ['Give the session a title of 3 to 120 characters.']);
  assert.deepEqual(errs(await start(host, { link: 'https://example.org/stream' })), ['Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.']);
  assert.deepEqual(errs(await start(host, { kind: 'camera' })), ['Live from the camera isn\'t connected yet. Go live with a stream or meeting link instead.']);
  assert.deepEqual(errs(await start(host, { event: crypto.randomUUID() })), ['That event isn\'t in this Space.']);
  const r = await start(host);
  assert.equal(r.status, 200);
  session = r.body;
  assert.deepEqual(errs(await start(host)), ['You\'re already live. End that session first.']);
  const row = await w.db.prepare('select s.*, l.url from live_sessions s join live_session_links l on l.session_id = s.id where s.id = ?1').bind(session).first();
  assert.equal(row.kind, 'embed');
  assert.equal(row.provider, 'youtube');
  assert.equal(row.description, 'Act one');
  assert.equal(row.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const notices = (await w.db.prepare("select profile_id, link from notifications where kind = 'live_now'").all()).results;
  assert.deepEqual(notices.map((x) => x.profile_id).sort(), [ana.id, ben.id, low.id].sort(), 'not the host, an AI account or someone who turned it off');
  assert.equal(notices[0].link, `/live/${session}`);
  const [line] = await audits('Went live: Table read');
  assert.equal(line.target_kind, 'space');
  assert.equal(line.target_id, CREW);
  assert.deepEqual(JSON.parse(line.after), { session, kind: 'link' });
});

test('reading sessions: members see them, watchers get the link, private Spaces stay private (live_sessions and live_session_links rules)', async () => {
  assert.deepEqual((await get(null, '/live/now')).body, []);
  const [s] = (await get(ana, '/live/now')).body;
  assert.equal(s.id, session);
  assert.deepEqual(s.space, { id: CREW, name: 'Crew Room', slug: 'crew' });
  assert.equal(s.host.handle, 'halhost');
  assert.equal(s.host.is_ai, false);
  assert.deepEqual(s.links, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', replay_url: null });
  assert.equal((await get(low, '/live/now')).body[0].links, null, 'below Live’s tier: no link');
  assert.deepEqual((await get(guide, '/live/now')).body, [], 'never an AI account (its session counts as signed out)');
  assert.equal((await get(ana, `/live/sessions/${session}`)).body.title, 'Table read');
  assert.equal((await get(ana, `/live/spaces/${CREW}/sessions`)).body.length, 1);
  assert.equal((await get(ana, `/live/sessions/${crypto.randomUUID()}`)).body, null);
  await w.db.prepare("insert into live_sessions (id, space_id, host_id, kind, provider, title, status) values ('55555555-5555-4555-8555-000000000001', ?1, ?2, 'embed', 'youtube', 'Secret read', 'live')").bind(SECRET, admin.id).run();
  assert.equal((await get(ben, '/live/now')).body.length, 1, 'not in the private Space');
  assert.equal((await get(ana, '/live/now')).body.length, 2);
  const status = (await get(ana, '/live/status')).body;
  assert.deepEqual(status.map((x) => x.title).sort(), ['Secret read', 'Table read']);
  assert.deepEqual(Object.keys(status[0]).sort(), ['eventId', 'hostId', 'id', 'spaceId', 'startedAt', 'title']);
  assert.deepEqual((await get(null, '/live/status')).body, []);
  await setModule(w, 'live', false);
  assert.deepEqual((await get(ana, '/live/now')).body, [], 'Live switched off');
  await setModule(w, 'live', true);
  await w.db.prepare("update live_sessions set status = 'ended', ended_at = ?1 where id = '55555555-5555-4555-8555-000000000001'").bind(new Date().toISOString()).run();
});

test('the chat and questions: who takes part, hidden messages, moderation (post_live_message, moderate_live_message, the live_messages rule)', async () => {
  const say = (who, body, kind = 'chat') => post(who, `/live/sessions/${session}/messages`, { kind, body });
  assert.deepEqual(errs(await say(null, 'hi')), ['Sign in to chat.']);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.deepEqual(errs(await say(guide, 'hi')), ['Sign in to chat.']);
  assert.deepEqual(errs(await say(ana, 'hi', 'shout')), ['Choose chat or a question.']);
  assert.deepEqual(errs(await say(low, 'hi')), ['You can\'t take part in this session.']);
  assert.deepEqual(errs(await say(ana, '   ')), ['Write something first.']);
  assert.deepEqual(errs(await say(ana, 'x'.repeat(501))), ['Keep it to 500 characters.']);
  const m1 = (await say(ana, ' Hello from the back row ')).body;
  const m2 = (await say(ben, 'When does act two start?', 'question')).body;
  assert.deepEqual(errs(await post(ben, `/live/messages/${m1}/moderate`, { action: 'hide' })), ['Only the host or a moderator can do that.']);
  assert.deepEqual(errs(await post(host, `/live/messages/${crypto.randomUUID()}/moderate`, { action: 'hide' })), ['That message isn\'t here.']);
  assert.deepEqual(errs(await post(host, `/live/messages/${m1}/moderate`, { action: 'pin' })), ['Choose answered, unanswered, hide or show.']);
  assert.equal((await post(host, `/live/messages/${m1}/moderate`, { action: 'hide' })).body, true);
  assert.equal((await post(host, `/live/messages/${m2}/moderate`, { action: 'answered' })).body, true);
  const seen = (await get(ben, `/live/sessions/${session}/messages`)).body;
  assert.deepEqual(seen.map((m) => m.body), ['When does act two start?'], 'hidden messages only for the host and moderators');
  assert.ok(seen[0].answered_at);
  assert.equal(seen[0].author.handle, 'benito');
  const hostSees = (await get(host, `/live/sessions/${session}/messages`)).body;
  assert.deepEqual(hostSees.map((m) => m.body), ['Hello from the back row', 'When does act two start?']);
  assert.ok(hostSees[0].hidden_at);
  assert.deepEqual((await get(low, `/live/sessions/${session}/messages`)).body, []);
  for (let i = 0; i < 9; i++) await say(ben, `quick ${i}`);
  assert.deepEqual(errs(await say(ben, 'one more')), ['Slow down a little: 10 messages a minute at most.']);
});

test('heartbeats keep a session going; live_status ends stale ones (live_heartbeat, end_stale_live_sessions)', async () => {
  assert.equal((await post(ana, `/live/sessions/${session}/heartbeat`)).body, false, 'not the host');
  assert.equal((await post(host, `/live/sessions/${session}/heartbeat`)).body, true);
  // A camera session whose host went quiet five minutes ago.
  const stale = '55555555-5555-4555-8555-000000000002';
  await w.db.batch([
    w.db.prepare("insert into live_sessions (id, space_id, host_id, kind, provider, title, status, started_at, last_seen_at) values (?1, ?2, ?3, 'camera', 'cloudflare_stream', 'Quiet camera', 'live', ?4, ?5)")
      .bind(stale, CREW, mod.id, ago(20 * 60e3), ago(5 * 60e3)),
    w.db.prepare('insert into live_session_links (session_id, url) values (?1, null)').bind(stale),
  ]);
  const list = (await get(ana, '/live/status')).body;
  assert.deepEqual(list.map((x) => x.title), ['Table read'], 'the stale one ended first');
  const ended = await w.db.prepare('select status, minutes, resource_id from live_sessions where id = ?1').bind(stale).first();
  assert.equal(ended.status, 'ended');
  assert.equal(ended.minutes, 17, 'counted up to 90 seconds after the last check-in');
  assert.equal((await w.db.prepare('select minutes from camera_minutes').first()).minutes, 17);
  const res = await w.db.prepare('select r.title, r.category_id, r.current_version, v.link_url from resources r join resource_versions v on v.resource_id = r.id where r.id = ?1').bind(ended.resource_id).first();
  assert.deepEqual({ ...res }, { title: 'Replay: Quiet camera', category_id: 'live-replays', current_version: 1, link_url: `https://community.theindiefilmcollective.org/live/${stale}` });
});

test('ending a session: the replay link, the library and the audit lines (end_live_session, save_live_to_library)', async () => {
  assert.deepEqual(errs(await post(ana, `/live/sessions/${session}/end`)), ['Only the host or a moderator can end this session.']);
  assert.deepEqual(errs(await post(host, `/live/sessions/${crypto.randomUUID()}/end`)), ['That session isn\'t here.']);
  assert.deepEqual(errs(await post(host, `/live/sessions/${session}/end`, { replay_link: 'https://zoom.us/j/123456789' })), ['A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.']);
  const r = await post(host, `/live/sessions/${session}/end`, { replay_link: '' });
  assert.equal(r.status, 200);
  const resource = r.body;
  const s = await w.db.prepare('select s.status, s.minutes, s.resource_id, l.replay_url from live_sessions s join live_session_links l on l.session_id = s.id where s.id = ?1').bind(session).first();
  assert.equal(s.status, 'ended');
  assert.equal(s.minutes, 1);
  assert.equal(s.resource_id, resource);
  assert.equal(s.replay_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube keeps the recording at the stream’s address');
  const res = await w.db.prepare('select description, created_by, space_id from resources where id = ?1').bind(resource).first();
  assert.match(res.description, /^Act one\n\nLive on [A-Z][a-z]{2} \d{1,2}, \d{4}, 1 min\. 9 chat messages and 1 question, kept with the replay\.$/, 'only messages still shown count');
  assert.equal(res.created_by, host.id);
  assert.equal(res.space_id, CREW);
  assert.equal((await audits('Added the resource Replay: Table read')).length, 1);
  const [line] = await audits('Ended a Live session: Table read');
  assert.deepEqual(JSON.parse(line.after), { session, replay: true, library: resource });
  assert.equal((await post(mod, `/live/sessions/${session}/end`)).body, resource, 'ending again gives the same resource');
  assert.deepEqual(errs(await post(ana, `/live/sessions/${session}/messages`, { kind: 'chat', body: 'late' })), ['This session has ended.']);
  // The resources switch's guard applies to the replay too, as it did on Supabase.
  await setModule(w, 'resources', false);
  const again = (await post(host, '/live/sessions', { space: CREW, kind: 'link', link: 'https://www.twitch.tv/somechannel', title: 'Second read' })).body;
  assert.deepEqual(errs(await post(host, `/live/sessions/${again}/end`)), ['The resource library is switched off right now.']);
  assert.equal(typeof (await post(mod, `/live/sessions/${again}/end`)).body, 'string', 'a moderator still can');
  await setModule(w, 'resources', true);
});

test('camera Live on Cloudflare Stream: host and viewer passes, the replay upload, finishing (live-pass, live_pass_role, live_replay)', async () => {
  await setLive(w, { camera_on: 1, camera_provider: 'cloudflare_stream' });
  const cam = (await post(host, '/live/sessions', { space: CREW, kind: 'camera', link: '', title: 'Camera read' })).body;
  assert.equal(typeof cam, 'string');
  assert.equal((await w.db.prepare('select provider from live_sessions where id = ?1').bind(cam).first()).provider, 'cloudflare_stream');
  assert.deepEqual((await post(null, '/live/pass', { sessionId: cam })).body, { error: 'Sign in first.' });
  assert.equal((await post(ana, '/live/pass', { sessionId: cam })).status, 409, 'the host hasn’t started the camera');
  outside.length = 0;
  const h1 = await post(host, '/live/pass', { action: 'pass', sessionId: cam });
  assert.equal(h1.status, 200);
  assert.equal(h1.body.role, 'host');
  assert.equal(h1.body.provider, 'cloudflare_stream');
  assert.equal(h1.body.credentials.kind, 'whip');
  assert.match(h1.body.credentials.whipUrl, /^https:\/\/customer-abc123xyz\.cloudflarestream\.com\/k{32}\/webRTC\/publish$/);
  assert.deepEqual(outside, [`POST api.cloudflare.com/client/v4/accounts/${ACCOUNT}/stream/live_inputs`]);
  assert.equal((await w.db.prepare('select input_uid from live_camera where session_id = ?1').bind(cam).first()).input_uid, INPUT_UID);
  const v1 = await post(ana, '/live/pass', { sessionId: cam });
  assert.equal(v1.body.role, 'viewer');
  assert.match(v1.body.credentials.whepUrl, /^https:\/\/customer-abc123xyz\.cloudflarestream\.com\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/webRTC\/play$/);
  assert.deepEqual((await post(low, '/live/pass', { sessionId: cam })).body, { error: 'You can’t join this session.' });
  assert.deepEqual((await post(ana, '/live/pass', { action: 'finish', sessionId: cam })).body, { error: 'Only the host can do that.' });
  const up = await post(host, '/live/pass', { action: 'replay-upload', sessionId: cam });
  assert.deepEqual(up.body, { uploadUrl: 'https://upload.videodelivery.net/one-time' });
  assert.equal((await get(ana, `/live/sessions/${cam}/replay`)).body, UPLOAD_UID);
  assert.equal((await get(low, `/live/sessions/${cam}/replay`)).body, null);
  outside.length = 0;
  assert.deepEqual((await post(host, '/live/pass', { action: 'finish', sessionId: cam })).body, { ok: true });
  assert.deepEqual(outside, [`DELETE api.cloudflare.com/client/v4/accounts/${ACCOUNT}/stream/live_inputs/${INPUT_UID}`]);
  assert.deepEqual((await post(host, '/live/pass', { action: 'rewind', sessionId: cam })).body, { error: 'Choose pass, replay-upload or finish.' });
  await post(host, `/live/sessions/${cam}/end`);
  const link = await w.db.prepare('select replay_url from live_session_links where session_id = ?1').bind(cam).first();
  assert.equal(link.replay_url, `https://community.theindiefilmcollective.org/live/${cam}`, 'the host’s recording plays on the session’s page');
  assert.ok((await get(admin, '/live/usage')).body.minutesThisMonth >= 18);
});

test('camera Live on Agora and Zoom, and Other links (readLiveProvider, start_live_session)', async () => {
  await setLive(w, { camera_provider: 'agora' });
  const ag = (await post(host, '/live/sessions', { space: CREW, kind: 'camera', link: '', title: 'Agora read' })).body;
  const hp = (await post(host, '/live/pass', { sessionId: ag })).body;
  assert.equal(hp.credentials.kind, 'agora');
  assert.equal(hp.credentials.clientRole, 'host');
  assert.equal(hp.credentials.channel, `ifc-${ag}`);
  assert.match(hp.credentials.token, /^007[A-Za-z0-9+/=]+$/);
  assert.equal((await post(ana, '/live/pass', { sessionId: ag })).body.credentials.clientRole, 'audience');
  await post(host, `/live/sessions/${ag}/end`);
  await setLive(w, { camera_provider: 'zoom' });
  const zm = (await post(host, '/live/sessions', { space: CREW, kind: 'camera', link: '', title: 'Zoom read' })).body;
  const zp = (await post(ana, '/live/pass', { sessionId: zm })).body;
  assert.deepEqual([zp.credentials.kind, zp.credentials.role, zp.credentials.topic], ['zoom-video', 'viewer', `ifc-live-${zm}`]);
  assert.ok(Date.parse(zp.expiresAt) - Date.now() > 29 * 60e3, 'Zoom passes last at least 30 minutes');
  await post(host, `/live/sessions/${zm}/end`);
  await setLive(w, { camera_provider: 'other' });
  assert.deepEqual(errs(await post(host, '/live/sessions', { space: CREW, kind: 'camera', link: 'ftp://x', title: 'Other read' })), ['Paste an https link to the stream or meeting.']);
  const ot = (await post(host, '/live/sessions', { space: CREW, kind: 'camera', link: 'https://cdn.example.org/show/index.m3u8', title: 'Other read' })).body;
  assert.equal((await w.db.prepare('select provider from live_sessions where id = ?1').bind(ot).first()).provider, 'hls');
  await post(host, `/live/sessions/${ot}/end`);
  await setLive(w, { camera_provider: 'cloudflare_stream', camera_on: 0 });
});

test('the camera is offered and started only when the chosen provider has all its keys (LIVE-003)', async () => {
  const refusal = 'Live from the camera isn\'t connected yet. Go live with a stream or meeting link instead.';
  const KEYS = {
    cloudflare_stream: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_STREAM_API_TOKEN: 'stream-token', CLOUDFLARE_STREAM_KEY_ID: 'key-1', CLOUDFLARE_STREAM_KEY_JWK: 'e30=', CLOUDFLARE_STREAM_CUSTOMER_CODE: CUSTOMER },
    agora: { AGORA_APP_ID: 'd'.repeat(32), AGORA_APP_CERTIFICATE: 'e'.repeat(32) },
    zoom: { ZOOM_VIDEO_SDK_KEY: 'zoomvideokey00001', ZOOM_VIDEO_SDK_SECRET: 'zoomvideosecret0000000001' },
  };
  const access = async (who, wk) => (await get(who, `/live/access?space=${CREW}`, wk)).body;
  for (const [name, keys] of Object.entries(KEYS)) {
    // Every other provider's keys are there, and all but one of its own: still not connected.
    const others = Object.assign({}, ...Object.entries(KEYS).filter(([k]) => k !== name).map(([, v]) => v), Object.fromEntries(Object.entries(keys).slice(1)));
    const wk = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ...others }, outbound: fakeOutside });
    try {
      await wk.db.batch([
        wk.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'members', 'group', '2026-01-02')").bind(CREW),
        wk.db.prepare('insert or ignore into live_settings (id) values (1)'),
      ]);
      const kHost = await person(wk, { name: 'Kit Host', role: 'moderator' });
      const member = await person(wk, { name: 'Mia Member' });
      await wk.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(CREW, member.id).run();
      await setLive(wk, { camera_on: 1, camera_provider: name });
      const a = await access(kHost, wk);
      assert.deepEqual([a.goLiveCamera, a.cameraConnected, a.cameraProvider], [true, false, name]);
      const r = await post(kHost, '/live/sessions', { space: CREW, kind: 'camera', link: '', title: 'No camera path' }, wk);
      assert.deepEqual(errs(r), [refusal], name);
      assert.equal((await wk.db.prepare('select count(*) as n from live_sessions').first()).n, 0, 'nobody is shown as live');
      assert.equal((await wk.db.prepare("select count(*) as n from notifications where kind = 'live_now'").first()).n, 0, 'nobody is told');
      assert.deepEqual((await get(member, '/live/status', wk)).body, []);
      // A link still works, and so does the Other provider, which needs no keys.
      const link = (await post(kHost, '/live/sessions', { space: CREW, kind: 'link', link: 'https://youtu.be/dQw4w9WgXcQ', title: 'By link' }, wk)).body;
      assert.match(link, /^[0-9a-f-]{36}$/);
      await post(kHost, `/live/sessions/${link}/end`, {}, wk);
      await setLive(wk, { camera_provider: 'other' });
      assert.equal((await access(kHost, wk)).cameraConnected, true);
    } finally { await wk.mf.dispose(); }
  }
  // All the keys: connected, unless the Super Admin has the camera switched off.
  for (const name of Object.keys(KEYS)) {
    await setLive(w, { camera_on: 1, camera_provider: name });
    assert.equal((await access(host, w)).cameraConnected, true, name);
    await setLive(w, { camera_on: 0 });
    assert.equal((await access(host, w)).cameraConnected, false);
  }
  await setLive(w, { camera_provider: 'cloudflare_stream' });
});

test('with no secrets set, every pass says "Not connected yet" and nothing is sent (live-pass, realtime-room, stream-video)', async () => {
  const bHost = await person(bare, { name: 'Bea Host', handle: 'beahost', role: 'moderator' });
  await setLive(bare, { camera_on: 1, meetings_on: 1, meeting_provider: 'cloudflare_realtime' });
  // A session started while the keys were there (it can't be started without them since LIVE-003).
  const cam = crypto.randomUUID();
  await bare.db.prepare("insert into live_sessions (id, space_id, host_id, kind, provider, title, status, started_at, last_seen_at) values (?1, ?2, ?3, 'camera', 'cloudflare_stream', 'Bare camera', 'live', ?4, ?4)").bind(cam, CREW, bHost.id, new Date().toISOString()).run();
  outside.length = 0;
  const r = await post(bHost, '/live/pass', { sessionId: cam }, bare);
  assert.equal(r.status, 503);
  assert.deepEqual(r.body, { error: 'Not connected yet: Cloudflare Stream Live (camera Live).', connected: false, provider: 'cloudflare_stream' });
  assert.deepEqual((await post(bHost, '/live/pass', { action: 'replay-upload', sessionId: cam }, bare)).body, { error: 'Not connected yet: Cloudflare Stream', connected: false });
  const meeting = (await post(bHost, '/meetings', { space: CREW, title: 'Bare meeting', description: '', starts_at: null }, bare)).body;
  const mp = await post(bHost, '/live/pass', { action: 'meeting-pass', meetingId: meeting }, bare);
  assert.deepEqual([mp.status, mp.body.error], [503, 'Not connected yet: Zoom (Video SDK).']);
  const rt = await post(bHost, '/meetings/realtime', { meetingId: meeting, action: 'join' }, bare);
  assert.deepEqual([rt.status, rt.body.error], [503, 'Video calls on Cloudflare Realtime aren’t set up yet.']);
  assert.deepEqual((await post(bHost, '/stream/video', { action: 'playback', uid: UPLOAD_UID }, bare)).body, { error: 'Not connected yet: Cloudflare Stream', connected: false });
  assert.deepEqual(outside, [], 'nothing reached an outside service');
});

let meeting;
test('Meetings: switched on, scheduled, joined up to the cap, left and ended (schedule_meeting, meeting_join, meeting_counts, end_meeting)', async () => {
  await setLive(w, { meetings_on: 0, meeting_participant_cap: 3, meeting_provider: 'zoom' });
  const schedule = (who, body) => post(who, '/meetings', { space: CREW, title: 'Notes session', description: '', starts_at: null, ...body });
  assert.deepEqual(errs(await schedule(null)), ['Sign in first.']);
  assert.deepEqual(errs(await schedule(host)), ['Meetings aren\'t switched on.']);
  await setLive(w, { meetings_on: 1 });
  assert.deepEqual((await get(ana, `/meetings/access?space=${CREW}`)).body, { meetingsOn: true, canHost: false, participantCap: 3, canJoinTier: true, provider: 'zoom' });
  assert.equal((await get(host, `/meetings/access?space=${CREW}`)).body.canHost, true);
  assert.deepEqual(errs(await schedule(ana)), ['Only the Super Admin, community moderators and this Space\'s moderators can start meetings here.']);
  assert.deepEqual(errs(await schedule(host, { starts_at: '2020-01-01T10:00:00Z' })), ['Choose a time from now to a year ahead.']);
  const later = (await schedule(host, { title: 'Later chat', starts_at: new Date(Date.now() + 86400e3).toISOString() })).body;
  meeting = (await schedule(host)).body;
  const list = (await get(ana, `/meetings/spaces/${CREW}`)).body;
  assert.deepEqual(list.map((m) => [m.title, m.status]), [['Notes session', 'live'], ['Later chat', 'scheduled']]);
  assert.equal(list[0].host.handle, 'halhost');
  assert.deepEqual((await get(guide, `/meetings/spaces/${CREW}`)).body, [], 'never AI accounts');
  assert.equal((await audits('Started a meeting: Notes session')).length, 1);
  assert.equal((await audits('Scheduled a meeting: Later chat')).length, 1);
  // Joining is the live-pass meeting-pass (Zoom Video SDK).
  const joinAs = (who) => post(who, '/live/pass', { action: 'meeting-pass', meetingId: meeting });
  const hj = await joinAs(host);
  assert.deepEqual([hj.status, hj.body.role, hj.body.credentials.kind, hj.body.credentials.topic], [200, 'host', 'zoom-video', `ifc-meeting-${meeting}`]);
  assert.equal((await joinAs(ana)).body.role, 'participant');
  assert.deepEqual((await joinAs(low)).body, { error: "You can't join this meeting." }, 'below Live’s tier (the database’s own words)');
  assert.equal((await joinAs(ben)).body.role, 'participant');
  assert.deepEqual((await joinAs(quiet)).body, { error: 'This meeting is full (3 people at most).' });
  assert.deepEqual((await get(ana, `/meetings/counts/${CREW}`)).body, { [meeting]: 3 });
  assert.equal((await post(ben, `/meetings/${meeting}/leave`)).body, true);
  assert.equal((await joinAs(quiet)).body.role, 'participant', 'a seat opened');
  assert.deepEqual(errs(await post(ana, `/meetings/${later}/start`)), ['Only the host or a moderator can start this meeting.']);
  assert.equal((await post(host, `/meetings/${later}/start`)).body, true);
  assert.equal((await get(ana, `/meetings/${later}`)).body.status, 'live');
  assert.deepEqual(errs(await post(ana, `/meetings/${later}/end`)), ['Only the host or a moderator can end this meeting.']);
  assert.equal((await post(mod, `/meetings/${later}/end`)).body, true);
  assert.equal((await get(ana, `/meetings/${later}`)).body.status, 'ended');
  assert.equal((await audits('Ended a meeting: Later chat')).length, 1);
});

test('Meetings on Cloudflare Realtime: join, publish, pull, heartbeat, usage and leaving (realtime-room, realtime_settle, forget_meeting_rtc)', async () => {
  const room = (who, body) => post(who, '/meetings/realtime', { meetingId: meeting, ...body });
  assert.equal((await room(ana, { action: 'join' })).status, 503, 'meetings still use Zoom');
  await setLive(w, { meeting_provider: 'cloudflare_realtime' });
  assert.equal((await room(ana, { action: 'join' })).status, 503, 'the realtime_video module is off');
  await setModule(w, 'realtime_video', true);
  assert.equal((await get(ana, `/meetings/access?space=${CREW}`)).body.provider, 'cloudflare_realtime');
  assert.deepEqual((await room(ana, { action: 'publish', offer: { type: 'offer', sdp: SDP }, tracks: [{ mid: '0', trackName: 'video' }] })).body, { error: 'Join the call first.' });
  const j = await room(ana, { action: 'join' });
  assert.deepEqual([j.status, j.body.role, j.body.iceServers], [200, 'participant', [{ urls: 'stun:stun.cloudflare.com:3478' }]]);
  assert.equal((await room(host, { action: 'join' })).body.role, 'host');
  assert.deepEqual((await room(host, { action: 'publish', offer: { type: 'offer', sdp: SDP }, tracks: [{ mid: '0', trackName: 'screen' }] })).body, { error: 'That camera or microphone can’t be shared.' });
  const pub = await room(host, { action: 'publish', offer: { type: 'offer', sdp: SDP }, tracks: [{ mid: '0', trackName: 'audio' }, { mid: '1', trackName: 'video' }] });
  assert.deepEqual(pub.body, { sessionDescription: { type: 'answer', sdp: SDP } });
  const pull = await room(ana, { action: 'pull', tracks: [{ profileId: host.id, trackName: 'video' }, { profileId: host.id, trackName: 'audio' }, { profileId: ben.id, trackName: 'video' }] });
  assert.equal(pull.body.requiresImmediateRenegotiation, true);
  assert.deepEqual(pull.body.tracks.map((t) => [t.mid, t.trackName, t.profileId]), [['10', 'video', host.id], ['11', 'audio', host.id]], 'only tracks someone in the meeting publishes');
  assert.deepEqual((await room(ana, { action: 'renegotiate', answer: { type: 'answer', sdp: SDP } })).body, { ok: true });
  const rtc = await w.db.prepare('select receiving_mids, receiving_video from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meeting, ana.id).first();
  assert.deepEqual([JSON.parse(rtc.receiving_mids).sort(), JSON.parse(rtc.receiving_video)], [['10', '11'], ['10']]);
  // An hour of one video feed, already received: the next check-in counts it.
  await w.db.prepare('update meeting_rtc set last_usage_at = ?2 where meeting_id = ?1').bind(meeting, ago(3600e3)).run();
  const beat = await room(ana, { action: 'heartbeat' });
  assert.deepEqual(beat.body.peers, [{ profileId: host.id, name: 'Hal Host', tracks: ['audio', 'video'] }]);
  assert.equal(beat.body.gbUsed, 0.6, 'one stream hour at 0.6 GB');
  assert.equal(beat.body.atCap, false);
  // A tiny cap: the Super Admin is warned once, and joining stops.
  await setLive(w, { realtime_monthly_gb_cap: 0.5 });
  await room(ana, { action: 'heartbeat' });
  await room(ana, { action: 'heartbeat' });
  const warn = (await w.db.prepare("select profile_id, detail, link from notifications where kind = 'usage_alert'").all()).results;
  assert.deepEqual(warn.map((x) => [x.profile_id, x.link]), [[admin.id, '/admin']]);
  assert.equal((await audits('Video calls reached 80% of this month%')).length, 1);
  assert.deepEqual((await room(ben, { action: 'join' })).body, { error: 'This meeting is full (3 people at most).', ended: true }, 'ben left; the seat went to someone else');
  const capped = await room(quiet, { action: 'join' });
  assert.deepEqual([capped.status, capped.body.atCap], [403, true]);
  await setLive(w, { realtime_monthly_gb_cap: 800 });
  assert.deepEqual((await room(ana, { action: 'close', mids: ['10'] })).body, { ok: true });
  assert.deepEqual(JSON.parse((await w.db.prepare('select receiving_video from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meeting, ana.id).first()).receiving_video), []);
  assert.deepEqual((await room(ana, { action: 'leave' })).body, { ok: true });
  assert.equal(await w.db.prepare('select 1 from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meeting, ana.id).first(), null, 'leaving forgets the connections');
  assert.deepEqual((await room(host, { action: 'dance' })).body.error, 'Choose join, publish, pull, renegotiate, close, heartbeat or leave.');
  assert.deepEqual((await post(ana, '/meetings/realtime', { meetingId: 'nope', action: 'join' })).body, { error: 'That meeting can’t be found.' });
  assert.equal((await post(host, `/meetings/${meeting}/end`)).body, true);
  assert.equal(await w.db.prepare('select 1 from meeting_rtc where meeting_id = ?1').bind(meeting).first(), null, 'ending forgets every connection');
  assert.equal((await w.db.prepare('select count(*) as n from meeting_participants where meeting_id = ?1 and left_at is null').bind(meeting).first()).n, 0);
  await setModule(w, 'realtime_video', false);
});

test('the Super Admin’s videos on Stream: upload, playback where shown, captions (stream-video, can_play_video, audit_stream_video)', async () => {
  assert.deepEqual((await post(null, '/stream/video', { action: 'playback', uid: UPLOAD_UID })).body, { error: 'Sign in first.' });
  assert.deepEqual((await post(ana, '/stream/video', { action: 'create-upload', title: 'Promo' })).body, { error: 'Only the Super Admin uploads video. Share video as a link instead.' });
  assert.deepEqual((await post(mod, '/stream/video', { action: 'create-upload', title: 'Promo' })).body, { error: 'Only the Super Admin uploads video. Share video as a link instead.' }, 'moderators share video as a link too');
  assert.deepEqual((await post(admin, '/stream/video', { action: 'create-upload', title: '  ' })).body, { error: 'Give the video a title.' });
  const up = await post(admin, '/stream/video', { action: 'create-upload', title: 'Promo reel' });
  assert.deepEqual(up.body, { uid: UPLOAD_UID, uploadUrl: 'https://upload.videodelivery.net/one-time' });
  assert.equal((await w.db.prepare('select created_by from stream_videos where uid = ?1').bind(UPLOAD_UID).first()).created_by, admin.id);
  const [line] = await audits('Uploaded the video Promo reel');
  assert.equal(line.detail, '"Cloudflare Stream"');
  const play = await post(admin, '/stream/video', { action: 'playback', uid: UPLOAD_UID });
  assert.equal(play.status, 200);
  assert.match(play.body.hls, /^https:\/\/customer-abc123xyz\.cloudflarestream\.com\/.+\/manifest\/video\.m3u8$/);
  // The camera session's replay (same uid in the stand-in) plays for people who may watch it.
  assert.equal((await post(ana, '/stream/video', { action: 'playback', uid: UPLOAD_UID })).status, 200);
  assert.deepEqual((await post(low, '/stream/video', { action: 'playback', uid: UPLOAD_UID })).body, { error: 'That video can’t be found.' });
  assert.deepEqual((await post(admin, '/stream/video', { action: 'add-captions', uid: UPLOAD_UID, language: 'english', vtt: 'WEBVTT\n' })).body, { error: 'Choose the captions’ language (for example en or es).' });
  assert.deepEqual((await post(admin, '/stream/video', { action: 'add-captions', uid: UPLOAD_UID, language: 'en', vtt: 'hello' })).body, { error: 'Captions must be a WebVTT (.vtt) file.' });
  assert.deepEqual((await post(ana, '/stream/video', { action: 'add-captions', uid: UPLOAD_UID, language: 'en', vtt: 'WEBVTT\n' })).body, { error: 'Only the Super Admin adds captions.' });
  assert.deepEqual((await post(admin, '/stream/video', { action: 'add-captions', uid: UPLOAD_UID, language: 'en', vtt: 'WEBVTT\n\n00:00.000 --> 00:01.000\nHi' })).body, { ok: true });
  assert.deepEqual(JSON.parse((await w.db.prepare('select captions from stream_videos where uid = ?1').bind(UPLOAD_UID).first()).captions), [{ language: 'en', label: 'en' }]);
  assert.equal((await audits('Changed the video Promo reel')).length, 1);
  assert.deepEqual((await post(admin, '/stream/video', { action: 'delete' })).body, { error: 'Unknown action.' });
});

test('a deleted account leaves Live and Meetings (forget_ai_live, forget_meetings)', async () => {
  const gone = await person(w, { name: 'Gil Gone', handle: 'gilgone', role: 'moderator', tier: 'storyteller' });
  const s = (await post(gone, '/live/sessions', { space: CREW, kind: 'link', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Going away' })).body;
  await post(gone, `/live/sessions/${s}/messages`, { kind: 'chat', body: 'bye' });
  await w.db.prepare('insert into meeting_participants (meeting_id, profile_id) values (?1, ?2)').bind(meeting, gone.id).run();
  await w.db.batch(forgetLiveStatements({ DB: w.db }, gone.id));
  assert.equal((await w.db.prepare('select status from live_sessions where id = ?1').bind(s).first()).status, 'ended');
  assert.equal((await w.db.prepare('select count(*) as n from live_messages where author_id = ?1').bind(gone.id).first()).n, 0);
  assert.equal(await w.db.prepare('select 1 from meeting_participants where profile_id = ?1').bind(gone.id).first(), null);
});
