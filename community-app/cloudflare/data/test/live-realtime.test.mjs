// Live from the camera over Cloudflare Realtime (LIVE-004): who sends, who watches, the seats, the count and the two caps.
// The video service is a stand-in; nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const CREW = '44444444-4444-4444-8444-000000000002';
const SECRET = '44444444-4444-4444-8444-000000000003';
const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40) };
const OFFER = { offer: { type: 'offer', sdp: SDP }, tracks: [{ mid: '0', trackName: 'video' }, { mid: '1', trackName: 'audio' }] };

let w; let n = 0; let seq = 0;
const outside = [];
async function sfu(req) {
  const url = new URL(req.url);
  const body = req.method === 'GET' ? null : await req.json().catch(() => null);
  outside.push({ call: `${req.method} ${url.pathname.replace(/^\/v1\/apps\/f+/, '')}`, body });
  const ok = (b) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
  if (url.pathname.endsWith('/sessions/new')) return ok({ sessionId: 'sess' + String(++seq).padStart(8, '0') });
  if (url.pathname.endsWith('/tracks/new')) {
    if (body.sessionDescription) return ok({ sessionDescription: { type: 'answer', sdp: SDP }, tracks: body.tracks });
    return ok({ requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: SDP }, tracks: body.tracks.map((t, i) => ({ mid: String(10 + i), trackName: t.trackName, sessionId: t.sessionId })) });
  }
  return ok({});
}
async function person(name, { role = 'member', tier = 'storyteller', extra = {}, spaces = [CREW] } = {}) {
  const id = crypto.randomUUID(); const token = 'lrt' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, '', ?6)").bind(id, `lr${n}@example.test`, name, 'lr' + n, role, tier),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ...spaces.map((s) => w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(s, id)),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const rt = (who, sessionId, action, extra = {}) => post(who, '/live/realtime', { sessionId, action, ...extra });
const errs = (r) => r.body?.errors ?? [];
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const set = (cols) => w.db.prepare(`update live_settings set ${Object.keys(cols).map((k, i) => `${k} = ?${i + 1}`).join(', ')}`).bind(...Object.values(cols)).run();
const usage = async () => (await w.db.prepare('select * from realtime_usage').first()) ?? {};
const near = (a, b, note) => assert.ok(Math.abs(a - b) < 0.1, `${note ?? ''} ${a} is not about ${b}`);
const rewind = (id, ms) => w.db.batch([
  w.db.prepare('update live_rtc_streams set counted_until = ?2 where session_id = ?1').bind(id, ago(ms)),
  w.db.prepare('update live_rtc_viewers set since = ?2 where session_id = ?1').bind(id, ago(ms)),
]);
const start = async (title = 'On camera', space = CREW) => {
  // A test that failed half way leaves its session running: only this file's own host has any.
  await w.db.prepare("update live_sessions set status = 'ended' where status = 'live'").run();
  const r = await post(admin, '/live/sessions', { space, kind: 'camera', title });
  assert.match(String(r.body), /^[0-9a-f-]{36}$/, JSON.stringify(r.body));
  return r.body;
};
const end = (id) => post(admin, `/live/sessions/${id}/end`, {});

let admin; let ana; let ben; let cal; let low; let ai; let outsider;
before(async () => {
  w = await startWorker({ bindings: KEYS, outbound: sfu });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'members', 'group', '2026-01-02')").bind(CREW),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'secret', 'Secret Room', 'private', 'group', '2026-01-03')").bind(SECRET),
    w.db.prepare("insert or ignore into resource_categories (id, label) values ('live-replays', 'Live replays')"),
    w.db.prepare('insert or ignore into live_settings (id) values (1)'),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('live', 1)"),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('realtime_video', 1)"),
    w.db.prepare(`insert into module_access (module_id, rule) values ('live', '{"kind":"min","tier":"storyteller","below":"view"}')`),
  ]);
  admin = await person('Ada Admin', { role: 'super_admin' });
  ana = await person('Ana Reyes', { spaces: [CREW, SECRET] }); ben = await person('Ben Ito'); cal = await person('Cal Moss');
  low = await person('Lou Low', { tier: 'community' }); ai = await person('Guide', { extra: { is_ai: 1 } }); outsider = await person('Oz Outside', { spaces: [] });
});
after(async () => { await w?.mf.dispose(); });

test('not chosen by default; needs the provider picked, camera Live on, the module on and its keys', async () => {
  const fresh = await w.db.prepare('select camera_provider, camera_on, live_monthly_gb_cap, live_viewer_limit from live_settings').first();
  assert.deepEqual(fresh, { camera_provider: 'cloudflare_stream', camera_on: 0, live_monthly_gb_cap: 400, live_viewer_limit: 100 });
  const saved = await post(admin, '/live/settings', { settings: { cameraProvider: 'cloudflare_realtime', cameraOn: true, cameraHosts: 'super_admin' } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.settings.camera_provider, 'cloudflare_realtime');
  const connected = async () => (await get(admin, `/live/access?space=${CREW}`)).body.cameraConnected;
  assert.equal(await connected(), true);
  await w.db.prepare("update community_modules set enabled = 0 where id = 'realtime_video'").run();
  assert.equal(await connected(), false, 'the module is off');
  assert.deepEqual(errs(await post(admin, '/live/sessions', { space: CREW, kind: 'camera', title: 'No module' })), ['Live from the camera isn\'t connected yet. Go live with a stream or meeting link instead.']);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'realtime_video'").run();
});

test('Live’s limit stays inside the shared cap, and the viewer limit is checked', async () => {
  const s = async (settings) => post(admin, '/live/settings', { settings });
  assert.equal((await s({ liveMonthlyGbCap: 900 })).body.settings.live_monthly_gb_cap, 800);
  assert.equal((await s({ liveMonthlyGbCap: 400, realtimeMonthlyGbCap: 300 })).body.settings.live_monthly_gb_cap, 300);
  for (const liveViewerLimit of [0, 501, 2.5]) assert.equal((await s({ liveViewerLimit })).status, 400);
  assert.equal((await s({ liveMonthlyGbCap: -1 })).status, 400);
  const back = (await s({ liveMonthlyGbCap: 400, realtimeMonthlyGbCap: 800, liveViewerLimit: 100 })).body;
  assert.deepEqual([back.settings.live_monthly_gb_cap, back.settings.realtime_monthly_gb_cap, back.liveGbThisMonth, back.otherGbThisMonth], [400, 800, 0, 0]);
});

test('the host sends once, viewers only receive, and only people who may watch get in', async () => {
  const id = await start();
  assert.deepEqual((await rt(ana, id, 'watch')).body, { waiting: true }, 'the host hasn’t started the camera');
  const pass = (await post(admin, '/live/pass', { action: 'pass', sessionId: id })).body;
  assert.deepEqual(pass.credentials, { kind: 'realtime', sessionId: id, role: 'host', replay: false }, 'no Stream keys: nowhere to keep a recording');
  assert.equal((await post(ana, '/live/pass', { action: 'pass', sessionId: id })).body.credentials.role, 'viewer');

  // A viewer can't send, whatever they ask for.
  for (const action of ['publish', 'stop']) assert.equal((await rt(ana, id, action, OFFER)).status, 400);
  outside.length = 0;
  const p = await rt(admin, id, 'publish', OFFER);
  assert.equal(p.status, 200); assert.equal(p.body.sessionDescription.type, 'answer');
  assert.deepEqual(outside.map((o) => o.call.replace(/sess\d+/, 'S')), ['POST /sessions/new', 'POST /sessions/S/tracks/new']);

  const got = await rt(ana, id, 'watch');
  assert.equal(got.status, 200); assert.equal(got.body.sessionDescription.type, 'offer');
  assert.ok(!JSON.stringify([p.body, got.body]).includes('sess0'), 'the video service’s ids stay on the server');
  assert.equal((await rt(ana, id, 'answer', { answer: { type: 'offer', sdp: SDP } })).status, 400, 'an answer only, never an offer');
  assert.equal((await rt(ana, id, 'answer', { answer: { type: 'answer', sdp: SDP } })).status, 200);
  assert.deepEqual((await rt(ana, id, 'beat')).body, { ok: true });
  assert.equal((await rt(admin, id, 'beat')).body.viewers, 1);

  assert.equal((await rt(null, id, 'watch')).status, 401);
  assert.equal((await rt(low, id, 'watch')).status, 403, 'below Live’s tier');
  assert.equal((await rt(ai, id, 'watch')).status, 401, 'an AI account isn’t even signed in');
  assert.equal((await rt(ana, crypto.randomUUID(), 'watch')).status, 403);
  assert.equal((await rt(ana, 'nope', 'watch')).status, 404);

  // The host connects again: viewers are told to.
  await rt(admin, id, 'publish', OFFER);
  assert.deepEqual((await rt(ana, id, 'beat')).body, { again: true });
  assert.equal((await rt(ana, id, 'watch')).status, 200);
  assert.deepEqual((await rt(ana, id, 'beat')).body, { ok: true });

  // Losing Live's tier ends the picture at the next beat.
  outside.length = 0;
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(ana.id).run();
  assert.deepEqual([(await rt(ana, id, 'beat')).body.ended, outside.at(-1).call.endsWith('/tracks/close')], [true, true]);
  assert.equal(await w.db.prepare('select 1 from live_rtc_viewers where profile_id = ?1').bind(ana.id).first(), null);
  await w.db.prepare("update profiles set tier = 'storyteller' where id = ?1").bind(ana.id).run();

  // Ending closes what the host sends, which ends it for everyone.
  await rt(ana, id, 'watch'); outside.length = 0;
  await end(id);
  assert.deepEqual(outside.map((o) => o.call.replace(/sess\d+/, 'S')), ['PUT /sessions/S/tracks/close']);
  assert.equal((await rt(ana, id, 'watch')).body.ended, true);
  assert.equal((await w.db.prepare('select count(*) as n from live_rtc_viewers').first()).n, 0);
});

test('a private Space’s Live is for its members; the Super Admin sees it by the same rule as before', async () => {
  const id = await start('Behind the door', SECRET);
  await rt(admin, id, 'publish', OFFER);
  assert.equal((await rt(ana, id, 'watch')).status, 200);
  for (const who of [ben, outsider]) assert.equal((await rt(who, id, 'watch')).status, 403);
  // Taken out of the Space while watching.
  await w.db.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(SECRET, ana.id).run();
  assert.equal((await rt(ana, id, 'beat')).body.ended, true);
  await end(id);
});

test('the viewer limit holds when two people ask at once; someone already in may connect again; a closed browser gives its seat back', async () => {
  await set({ live_viewer_limit: 1 });
  const id = await start();
  await rt(admin, id, 'publish', OFFER);
  const both = await Promise.all([rt(ana, id, 'watch'), rt(ben, id, 'watch')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 403]);
  const [inside, waiting] = both[0].status === 200 ? [ana, ben] : [ben, ana];
  assert.deepEqual(both.find((r) => r.status === 403).body, { error: 'Live is full right now.', full: true });
  assert.equal((await rt(inside, id, 'watch')).status, 200, 'reconnecting keeps the seat');
  await w.db.prepare('update live_rtc_viewers set last_beat_at = ?1').bind(ago(80e3)).run();
  assert.equal((await rt(waiting, id, 'watch')).status, 200);
  outside.length = 0;
  assert.equal((await rt(admin, id, 'beat')).body.viewers, 1);
  assert.equal(outside.filter((o) => o.call.endsWith('/tracks/close')).length, 1, 'the quiet one is closed');
  assert.deepEqual((await rt(inside, id, 'beat')).body, { again: true }, 'and may ask again');
  assert.equal((await rt(waiting, id, 'leave')).status, 200);
  assert.equal((await rt(inside, id, 'watch')).status, 200);
  await end(id); await set({ live_viewer_limit: 100 });
});

test('every viewer’s video counts, once, toward the shared cap and Live’s part', async () => {
  await w.db.prepare('delete from realtime_usage').run();
  await w.db.prepare("insert into realtime_usage (month, stream_minutes) values (strftime('%Y-%m-01', 'now'), 100)").run();
  const id = await start();
  await rt(admin, id, 'publish', OFFER);
  for (const p of [ana, ben, cal]) await rt(p, id, 'watch');
  await rewind(id, 10 * 60e3);
  // Two counts at the same moment: the ten minutes count once.
  await Promise.all([rt(admin, id, 'beat'), rt(admin, id, 'beat')]);
  near((await usage()).live_stream_minutes, 30, 'three viewers for ten minutes');
  near((await usage()).stream_minutes, 130);
  // One leaves after two more minutes; one closed the browser four minutes ago (counted to 75 seconds after their last beat).
  await rewind(id, 6 * 60e3);
  await w.db.prepare('update live_rtc_viewers set last_beat_at = ?2 where profile_id = ?1').bind(ben.id, ago(4 * 60e3)).run();
  await rt(ana, id, 'leave');
  near((await usage()).live_stream_minutes, 30 + 6 + 3.25 + 6);
  await rewind(id, 60e3);
  await end(id);
  near((await usage()).live_stream_minutes, 45.25 + 1, 'ending counts the rest, and not the one who had gone');
  const u = (await get(admin, '/live/usage')).body;
  assert.deepEqual([u.liveGbThisMonth, u.otherGbThisMonth, u.realtimeGbThisMonth], [0.46, 1, 1.46]);
});

test('a host whose browser closes: the session goes stale, the count is settled and the picture ends', async () => {
  await w.db.prepare('delete from realtime_usage').run();
  const id = await start();
  await rt(admin, id, 'publish', OFFER); await rt(ana, id, 'watch');
  await rewind(id, 2 * 60e3);
  await w.db.prepare('update live_sessions set last_seen_at = ?2 where id = ?1').bind(id, ago(100e3)).run();
  outside.length = 0;
  await get(ben, '/live/status');
  assert.equal((await w.db.prepare('select status from live_sessions where id = ?1').bind(id).first()).status, 'ended');
  assert.ok(outside.some((o) => o.call.endsWith('/tracks/close')));
  near((await usage()).live_stream_minutes, 2);
});

test('at 80 percent the host is told and the Super Admin gets one notice; at Live’s limit nobody new starts or joins; at the shared cap it stops', async () => {
  await w.db.prepare('delete from realtime_usage').run();
  await w.db.prepare("delete from notifications where kind = 'usage_alert'").run();
  // 0.6 GB for each hour of video: 320 GB is 32,000 minutes.
  const used = (all, live) => w.db.prepare("insert into realtime_usage (month, stream_minutes, live_stream_minutes) values (strftime('%Y-%m-01', 'now'), ?1, ?2) on conflict (month) do update set stream_minutes = ?1, live_stream_minutes = ?2").bind(all, live).run();
  const notices = async () => (await w.db.prepare("select detail from notifications where kind = 'usage_alert'").all()).results.map((r) => r.detail);
  await used(33000, 31000);
  const id = await start();
  await rt(admin, id, 'publish', OFFER); await rt(ana, id, 'watch');
  assert.equal((await rt(admin, id, 'beat')).body.nearLimit, false);
  await used(34000, 32500);
  const b = (await rt(admin, id, 'beat')).body;
  assert.deepEqual([b.nearLimit, b.liveAtCap, b.liveCap], [true, false, 400]);
  await rt(admin, id, 'beat');
  assert.deepEqual(await notices(), ['Live at 325 of 400 GB this month']);

  await used(42000, 40000);
  assert.equal((await rt(admin, id, 'beat')).body.liveAtCap, true);
  assert.equal((await rt(ben, id, 'watch')).body.atCap, true, 'nobody new');
  assert.equal((await rt(ana, id, 'watch')).status, 200, 'people already watching may connect again');
  assert.equal((await rt(admin, id, 'publish', OFFER)).status, 200, 'and so may the host');
  assert.equal((await get(admin, `/live/access?space=${CREW}`)).body.cameraAtCap, true);
  await end(id);
  assert.deepEqual(errs(await post(admin, '/live/sessions', { space: CREW, kind: 'camera', title: 'Too late' })), ['This month’s Live video is used up. Live from the camera can start again next month, and Live from a link still works.']);

  // Calls used the rest: the shared cap stops a running Live for everyone.
  await used(33000, 1000);
  const two = await start('Shared cap');
  await rt(admin, two, 'publish', OFFER); await rt(ana, two, 'watch');
  await used(80100, 1000);
  outside.length = 0;
  assert.equal((await rt(admin, two, 'beat')).body.atCap, true);
  assert.ok(outside.some((o) => o.call.endsWith('/tracks/close')));
  assert.deepEqual((await rt(ana, two, 'beat')).body, { waiting: true });
  assert.equal((await rt(ana, two, 'watch')).body.waiting, true);
  assert.equal((await rt(admin, two, 'publish', OFFER)).status, 403);
  await end(two);
  await w.db.prepare('delete from realtime_usage').run();
});

test('the work one more viewer makes for the database (printed for the log)', async () => {
  const { default: worker } = await import('../src/index.js');
  const id = await start();
  await rt(admin, id, 'publish', OFFER);
  const others = [];
  for (let i = 0; i < 20; i += 1) others.push(await person(`Viewer ${i}`));
  for (const p of others) await rt(p, id, 'watch');
  const seen = { statements: 0, read: 0, written: 0 };
  const note = (r) => { seen.statements += 1; seen.read += r?.meta?.rows_read ?? 0; seen.written += r?.meta?.rows_written ?? 0; return r; };
  const real = w.db;
  const wrap = (st) => new Proxy(st, { get: (t, k) => {
    if (k === 'bind') return (...a) => wrap(t.bind(...a));
    if (k === '__st') return t;
    if (k === 'first') return async (col) => { const r = note(await t.all()); const row = r.results[0] ?? null; return row && col ? row[col] : row; };
    if (k === 'all' || k === 'run') return async () => note(await t[k]());
    const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
  } });
  const db = { prepare: (q) => wrap(real.prepare(q)), batch: async (l) => { const r = await real.batch(l.map((s) => s.__st ?? s)); r.forEach(note); return r; } };
  const measure = async (who, action) => {
    Object.assign(seen, { statements: 0, read: 0, written: 0 });
    const req = new Request('https://data.example.test/live/realtime', { method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: id, action }) });
    const res = await worker.fetch(req, { ...KEYS, DB: db }, { waitUntil() {}, passThroughOnException() {} });
    assert.equal(res.status, 200, await res.clone().text());
    return { ...seen };
  };
  const viewer = await measure(others[0], 'beat');
  const host = await measure(admin, 'beat');
  console.log('viewer beat', JSON.stringify(viewer), 'host beat with 20 watching', JSON.stringify(host));
  assert.ok(viewer.written <= 2, 'a viewer’s beat stays light');
  await end(id);
});
