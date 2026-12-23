// Messenger-style chat heads and one-to-one calls (MSG-001; migrations/0097_messenger_chat_heads.sql). Switch
// messenger_chat_heads starts off, folded under Messages. With it off (or its row missing) every /calls route is 404
// module_off. On: a call rings the other member (they read it from GET /calls/incoming), who accepts or declines; a ring
// nobody answers reads missed; a blocked person can't call; only the two people can read a call or join its media (the
// Super Admin included); "Active ... ago" shows only to someone they already talk to and respects "Show when I'm online".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const ID = 'messenger_chat_heads';
const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
let w;
let n = 0;
let rtcSeq = 0;
const outside = [];

async function fakeOutside(req) {
  const url = new URL(req.url);
  outside.push(`${req.method} ${url.hostname}${url.pathname}`);
  const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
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

async function person({ role = 'member', name, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-mc' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `mc-${n}@example.test`, name ?? `Person ${n}`, `mcperson${n}`, role),
    w.db.prepare("insert into account_settings (profile_id, who_can_message) values (?1, 'everyone')").bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const status = async (id) => (await w.db.prepare('select status from messenger_calls where id = ?1').bind(id).first())?.status;
const endAll = () => w.db.prepare("update messenger_calls set status = 'ended' where status in ('ringing', 'accepted')").run();

let boss; let ana; let ben; let cal; let dee;
before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40) },
    outbound: fakeOutside,
  });
  await w.db.prepare('insert or ignore into live_settings (id) values (1)').run();
  boss = await person({ role: 'super_admin', name: 'Rae Okafor' });
  ana = await person({ name: 'Ana Lindqvist' });
  ben = await person({ name: 'Ben Achterberg' });
  cal = await person({ name: 'Cal Moreau' });
  dee = await person({ name: 'Dee Varga', settings: { show_online: 0 } });
});
after(async () => { await w?.mf.dispose(); });

test('registered like every off-to-start switch: seeded off by 0097, in SEEDED_OFF, a feature of Messages', async () => {
  const sql = readFileSync(root + 'migrations/0097_messenger_chat_heads.sql', 'utf8');
  assert.match(sql, /insert or ignore into community_modules \(id, enabled\) values \('messenger_chat_heads', 0\);/);
  assert.ok(!/record|transcript|body text/i.test(sql.replace(/--.*$/gm, '')), 'no column for what was said or shown');
  assert.ok(SEEDED_OFF.has(ID));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === ID);
  assert.deepEqual({ defaultOn: entry?.defaultOn, level: entry?.level, parent: entry?.parent, gate: entry?.gate },
    { defaultOn: false, level: 'feature', parent: 'messages', gate: 'messages' });
  assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(ID).first()).enabled, 0);
  const cat = (await get(boss, '/admin/modules/catalog')).body.modules.find((m) => m.id === ID);
  assert.deepEqual({ on: cat.on, effective: cat.effective }, { on: false, effective: false });
  assert.equal((await post(ana, `/admin/modules/${ID}`, { on: true })).status, 403, 'a member cannot turn it on');
});

test('switch off (and a missing row): every /calls route is 404 module_off, the Super Admin too; nothing is stored', async () => {
  for (const who of [ana, boss]) {
    for (const [m, p, b] of [['POST', '/calls', { to: ben.id, kind: 'voice' }], ['GET', '/calls/incoming'], ['GET', `/calls/last-active/${ben.id}`],
      ['POST', '/calls/realtime', { callId: crypto.randomUUID(), action: 'join' }], ['GET', `/calls/${crypto.randomUUID()}`]]) {
      const r = m === 'GET' ? await get(who, p) : await post(who, p, b);
      assert.equal(r.status, 404, `${m} ${p}`);
      assert.equal(r.body.error, 'module_off');
    }
  }
  await w.db.prepare('delete from community_modules where id = ?1').bind(ID).run();
  assert.equal((await get(boss, '/calls/incoming')).status, 404, 'a missing row reads off');
  await setSwitch(ID, false);
  assert.equal((await w.db.prepare('select count(*) as n from messenger_calls').first()).n, 0);
  assert.equal((await w.db.prepare('select count(*) as n from messenger_last_active').first()).n, 0);
});

test('on: a voice call rings the other member, who accepts; both read it; a third person and the Super Admin cannot', async () => {
  assert.equal((await post(boss, `/admin/modules/${ID}`, { on: true })).status, 200);
  await setSwitch('realtime_video', true);
  // Folded under Messages: Messages off closes it for members.
  await setSwitch('messages', false);
  assert.equal((await get(ana, '/calls/incoming')).status, 404);
  await setSwitch('messages', true);

  assert.deepEqual((await get(ben, '/calls/incoming')).body, { incoming: null, current: null });
  const start = await post(ana, '/calls', { to: ben.id, kind: 'voice' });
  assert.equal(start.status, 200);
  const call = start.body.call;
  assert.deepEqual({ kind: call.kind, status: call.status, direction: call.direction, otherId: call.otherId, otherName: call.otherName },
    { kind: 'voice', status: 'ringing', direction: 'outgoing', otherId: ben.id, otherName: 'Ben Achterberg' });

  const ring = (await get(ben, '/calls/incoming')).body.incoming;
  assert.deepEqual({ id: ring.id, direction: ring.direction, otherName: ring.otherName, kind: ring.kind }, { id: call.id, direction: 'incoming', otherName: 'Ana Lindqvist', kind: 'voice' });
  assert.equal((await get(ana, '/calls/incoming')).body.incoming, null, 'the caller is not rung');
  assert.equal((await get(ana, '/calls/incoming')).body.current.id, call.id);

  assert.equal((await post(ana, `/calls/${call.id}/answer`, { accept: true })).status, 404, 'only the person called can answer');
  for (const who of [cal, boss]) {
    assert.equal((await get(who, `/calls/${call.id}`)).status, 404, 'R-003: nobody else reads the call');
    assert.equal((await post(who, `/calls/${call.id}/end`)).status, 404);
    assert.equal((await post(who, '/calls/realtime', { callId: call.id, action: 'join' })).status, 404, 'R-003: nobody else joins');
  }
  assert.equal((await post(ana, '/calls/realtime', { callId: call.id, action: 'join' })).status, 403, 'no media before it is answered');

  const yes = await post(ben, `/calls/${call.id}/answer`, { accept: true });
  assert.equal(yes.body.call.status, 'accepted');
  assert.equal((await get(ana, `/calls/${call.id}`)).body.call.status, 'accepted', 'the caller sees it was answered');
  assert.equal((await post(cal, '/calls', { to: ben.id, kind: 'video' })).body.code, 'busy', 'one call at a time: busy');
  assert.equal((await post(ana, '/calls', { to: cal.id, kind: 'video' })).status, 409, 'the caller is on a call too');

  // Media: the same steps as Meetings, only between the two of them.
  const room = (who, body) => post(who, '/calls/realtime', { callId: call.id, ...body });
  assert.deepEqual((await room(ana, { action: 'join' })).body, { role: 'participant', iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
  assert.equal((await room(ben, { action: 'join' })).status, 200);
  assert.deepEqual((await room(ben, { action: 'publish', offer: { type: 'offer', sdp: SDP }, tracks: [{ mid: '0', trackName: 'audio' }, { mid: '1', trackName: 'video' }] })).body,
    { sessionDescription: { type: 'answer', sdp: SDP } });
  const pull = await room(ana, { action: 'pull', tracks: [{ profileId: ben.id, trackName: 'video' }, { profileId: cal.id, trackName: 'video' }] });
  assert.deepEqual(pull.body.tracks.map((t) => [t.trackName, t.profileId]), [['video', ben.id]], 'only the other person of the call');
  assert.deepEqual((await room(ana, { action: 'renegotiate', answer: { type: 'answer', sdp: SDP } })).body, { ok: true });
  const beat = await room(ana, { action: 'heartbeat' });
  assert.deepEqual(beat.body.peers, [{ profileId: ben.id, name: 'Ben Achterberg', tracks: ['audio', 'video'] }]);
  assert.equal(beat.body.atCap, false);

  const end = await post(ana, `/calls/${call.id}/end`);
  assert.equal(end.body.call.status, 'ended');
  assert.equal((await w.db.prepare('select count(*) as n from messenger_call_rtc where call_id = ?1').bind(call.id).first()).n, 0, 'connections forgotten');
  assert.equal((await room(ben, { action: 'heartbeat' })).status, 403, 'the other side learns it ended');
  const cols = (await w.db.prepare("select name from pragma_table_info('messenger_calls')").all()).results.map((r) => r.name);
  assert.deepEqual(cols.sort(), ['answered_at', 'callee_id', 'caller_id', 'created_at', 'ended_at', 'id', 'kind', 'status'], 'nothing recorded');
});

test('decline, cancel and a ring nobody answers (missed)', async () => {
  await endAll();
  const a = (await post(ana, '/calls', { to: ben.id, kind: 'video' })).body.call;
  assert.equal((await post(ben, `/calls/${a.id}/answer`, { accept: false })).body.call.status, 'declined');
  assert.equal((await get(ben, '/calls/incoming')).body.incoming, null);
  assert.equal((await get(ana, `/calls/${a.id}`)).body.call.status, 'declined', 'the caller sees the decline');

  const b = (await post(ana, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  assert.equal((await post(ana, `/calls/${b.id}/end`)).body.call.status, 'cancelled');
  assert.equal((await get(ben, '/calls/incoming')).body.incoming, null, 'a cancelled ring stops ringing');

  const c = (await post(ana, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  await w.db.prepare('update messenger_calls set created_at = ?2 where id = ?1').bind(c.id, new Date(Date.now() - 60_000).toISOString()).run();
  assert.equal((await get(ben, '/calls/incoming')).body.incoming, null);
  assert.equal(await status(c.id), 'missed');
  assert.equal((await post(ben, `/calls/${c.id}/answer`, { accept: true })).status, 409, 'too late to answer');
});

test('blocks: a blocked person cannot call, either way, and a block placed while ringing hides the ring', async () => {
  await endAll();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ben.id, cal.id).run();
  const r = await post(cal, '/calls', { to: ben.id, kind: 'voice' });
  assert.deepEqual([r.status, r.body.error], [403, 'You can’t call this member.'], 'the refusal does not say why');
  assert.equal((await post(ben, '/calls', { to: cal.id, kind: 'voice' })).status, 403, 'nor the blocker the blocked');
  assert.equal((await w.db.prepare('select count(*) as n from messenger_calls where caller_id = ?1 or callee_id = ?1').bind(cal.id).first()).n, 0);
  await w.db.prepare('delete from member_blocks').run();

  const ring = (await post(cal, '/calls', { to: ben.id, kind: 'voice' })).body.call;
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ben.id, cal.id).run();
  assert.equal((await get(ben, '/calls/incoming')).body.incoming, null);
  assert.equal((await post(ben, `/calls/${ring.id}/answer`, { accept: true })).status, 403);
  await w.db.prepare('delete from member_blocks').run();
  assert.equal((await post(ana, '/calls', { to: ana.id, kind: 'voice' })).status, 404, 'not yourself');
});

test('"Active ... ago": written by the ringing check, shown only to someone you talk to, never when they hide being online', async () => {
  await endAll();
  await get(ben, '/calls/incoming');
  await get(dee, '/calls/incoming');
  const key = (x, y) => (x < y ? `${x}:${y}` : `${y}:${x}`);
  assert.deepEqual((await get(ana, `/calls/last-active/${ben.id}`)).body, { lastActiveAt: null }, 'no conversation yet');
  await w.db.batch([key(ana.id, ben.id), key(ana.id, dee.id)].map((k) => w.db.prepare('insert into conversations (pair_key) values (?1)').bind(k)));
  const seen = (await get(ana, `/calls/last-active/${ben.id}`)).body.lastActiveAt;
  assert.ok(seen && Date.now() - Date.parse(seen) < 60_000);
  assert.deepEqual((await get(ana, `/calls/last-active/${dee.id}`)).body, { lastActiveAt: null }, 'show_online off');
  assert.deepEqual((await get(cal, `/calls/last-active/${ben.id}`)).body, { lastActiveAt: null }, 'no conversation with them');
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ben.id, ana.id).run();
  assert.deepEqual((await get(ana, `/calls/last-active/${ben.id}`)).body, { lastActiveAt: null }, 'never across a block');
  await w.db.prepare('delete from member_blocks').run();
});

test('Realtime not set up or at the monthly cap: no call starts', async () => {
  await endAll();
  await setSwitch('realtime_video', false);
  assert.equal((await post(ana, '/calls', { to: ben.id, kind: 'video' })).status, 503);
  await setSwitch('realtime_video', true);
  await w.db.prepare('update live_settings set realtime_monthly_gb_cap = 0').run();
  assert.equal((await post(ana, '/calls', { to: ben.id, kind: 'video' })).body.atCap, true);
  await w.db.prepare('update live_settings set realtime_monthly_gb_cap = 800').run();
});
