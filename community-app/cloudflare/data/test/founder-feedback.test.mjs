// A founding member's feedback (FOUNDER-001, migrations/0091_founder_feedback.sql): the online dot, the chat button setting
// and choosing a handle, each behind its own switch, all off to start. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { newAccountStatements } from '../src/auth/accounts.js';

let w;
const ORIGIN = 'https://ifc-staging.pages.dev';
before(async () => {
  w = await startWorker({ durableObjects: { PRESENCE: 'PresenceRoom' }, bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
});
after(async () => { await w?.mf.dispose(); });

const turn = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
let n = 0;
/** A member made the way sign-up makes one, with a session. */
async function join(name) {
  n += 1;
  const id = crypto.randomUUID();
  const token = `founder${n}` + 'f'.repeat(40);
  await w.db.batch([
    ...(await newAccountStatements({ DB: w.db }, id, `founder${n}@example.test`, name)),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  const row = (cols = 'handle, handle_changed_at, handle_early_fix_at') => w.db.prepare(`select ${cols} from profiles where id = ?1`).bind(id).first();
  return { id, token, row };
}
const settingsOf = async (m) => (await w.call('/settings', { token: m.token })).body;
const change = (m, handle) => w.call('/profile/handle', { method: 'POST', token: m.token, body: { handle } });
const rules = async (m) => (await w.call('/profile/handle-rules', { token: m.token })).body;
const basics = (m, handle) => w.call('/onboarding/step', { method: 'POST', token: m.token, body: { step: 'basics', data: { displayName: 'Nia Cole', location: 'Newark, NJ', ...(handle === undefined ? {} : { handle }) } } });
const page = async (handle) => (await w.call(`/profile-page/${handle}`)).body;

test('the migration seeds all three switches off, and changes no one who is already here', async () => {
  const rows = (await w.db.prepare("select id, enabled from community_modules where id in ('quiet_online_dot', 'chat_icon_setting', 'handle_choice')").all()).results;
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.enabled === 0));
});

test('quiet_online_dot: members who join while it is on start with the dot off; everyone else keeps theirs', async () => {
  const before = await join('Ana Reyes');
  assert.equal((await settingsOf(before)).show_online, true);
  await turn('quiet_online_dot', true);
  const later = await join('Ben Ortiz');
  assert.equal((await settingsOf(later)).show_online, false);
  assert.equal((await settingsOf(before)).show_online, true, 'already here: unchanged');
  // They can turn it on themselves.
  assert.equal((await w.call('/settings', { method: 'PUT', token: later.token, body: { show_online: true } })).body.show_online, true);
  await turn('quiet_online_dot', false);
  assert.equal((await settingsOf(await join('Cal Dean'))).show_online, true);
});

test('presence follows the saved setting: with it off, a page that says "show" still never lists the member', async () => {
  const m = await join('Dee Fox');
  const open = async (protocols) => {
    const res = await w.mf.dispatchFetch('https://data.local/presence', { headers: { Upgrade: 'websocket', Origin: ORIGIN, 'Sec-WebSocket-Protocol': protocols.join(', ') } });
    assert.equal(res.status, 101);
    const lists = []; res.webSocket.addEventListener('message', (e) => { if (e.data !== 'pong') lists.push(JSON.parse(e.data).ids); });
    res.webSocket.accept();
    return { ws: res.webSocket, lists };
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const watcher = await open(['ifc-presence']);
  await w.call('/settings', { method: 'PUT', token: m.token, body: { show_online: false } });
  const hidden = await open(['ifc-presence', m.token]);
  hidden.ws.send(JSON.stringify({ type: 'show', on: true }));
  await settle();
  assert.ok(!watcher.lists.flat().includes(m.id), 'off: never listed');
  hidden.ws.close(1000, 'bye');
  await w.call('/settings', { method: 'PUT', token: m.token, body: { show_online: true } });
  const shown = await open(['ifc-presence', m.token]);
  shown.ws.send(JSON.stringify({ type: 'show', on: true }));
  await settle();
  assert.ok(watcher.lists.at(-1).includes(m.id), 'on: listed');
  shown.ws.close(1000, 'bye'); watcher.ws.close(1000, 'bye');
});

test('turning the dot off hides the member at once, whatever their other open pages say, and turning it on lists them again', async () => {
  const m = await join('Ivy Lane');
  const put = (body) => w.call('/settings', { method: 'PUT', token: m.token, body });
  const open = async (protocols) => {
    const res = await w.mf.dispatchFetch('https://data.local/presence', { headers: { Upgrade: 'websocket', Origin: ORIGIN, 'Sec-WebSocket-Protocol': protocols.join(', ') } });
    let last = []; res.webSocket.addEventListener('message', (e) => { if (e.data !== 'pong') last = JSON.parse(e.data).ids; });
    res.webSocket.accept();
    return { ws: res.webSocket, listed: () => last.includes(m.id) };
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const watcher = await open(['ifc-presence']);
  const phone = await open(['ifc-presence', m.token]);
  const laptop = await open(['ifc-presence', m.token]);
  for (const s of [phone, laptop]) s.ws.send(JSON.stringify({ type: 'show', on: true }));
  await settle();
  assert.ok(watcher.listed());
  // Turned off on the laptop; the phone still says "show", and says it again.
  assert.equal((await put({ show_online: false })).body.show_online, false);
  await settle();
  assert.ok(!watcher.listed(), 'hidden at once');
  phone.ws.send(JSON.stringify({ type: 'show', on: false }));
  phone.ws.send(JSON.stringify({ type: 'show', on: true }));
  await put({ theme: 'light' });
  await settle();
  assert.ok(!watcher.listed(), 'still hidden');
  await put({ show_online: true });
  await settle();
  assert.ok(watcher.listed(), 'back on');
  for (const s of [watcher, phone, laptop]) s.ws.close(1000, 'bye');
});

test('chat_icon_setting: saved only while the switch is on; off, the other settings still save', async () => {
  const m = await join('Eli Gray');
  const put = (body) => w.call('/settings', { method: 'PUT', token: m.token, body });
  let r = await put({ theme: 'light', chat_icon_messages_only: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.theme, 'light');
  assert.equal(r.body.chat_icon_messages_only, false);
  await turn('chat_icon_setting', true);
  r = await put({ chat_icon_messages_only: true });
  assert.equal(r.body.chat_icon_messages_only, true);
  assert.equal((await put({ chat_icon_messages_only: 'yes' })).status, 400);
  await turn('chat_icon_setting', false);
});

test('before the migration (no switch rows, no columns) sign-up, settings and handle changes work as they do today', async () => {
  await w.db.batch([
    w.db.prepare("delete from community_modules where id in ('quiet_online_dot', 'chat_icon_setting', 'handle_choice')"),
    w.db.prepare('alter table account_settings drop column chat_icon_messages_only'),
    w.db.prepare('alter table profiles drop column handle_early_fix_at'),
  ]);
  const m = await join('Fay Hill');
  assert.equal((await settingsOf(m)).show_online, true);
  assert.equal((await w.call('/settings', { method: 'PUT', token: m.token, body: { theme: 'light', chat_icon_messages_only: true } })).status, 200);
  assert.equal((await w.call('/profile/handle-rules', { token: m.token })).status, 404);
  assert.equal((await basics(m, 'fayfilms')).status, 200, 'the handle is not read');
  assert.equal((await m.row('handle')).handle, 'fayhill');
  assert.equal((await change(m, 'fayfilms')).status, 200);
  assert.equal((await change(m, 'fayagain')).status, 400);
  // Admin can't turn them on yet: they need the migration's columns.
  const admin = await join('Jo Kerr');
  await w.db.prepare("update profiles set platform_role = 'super_admin' where id = ?1").bind(admin.id).run();
  for (const id of ['quiet_online_dot', 'chat_icon_setting', 'handle_choice']) {
    for (const on of [false, true]) {
      const r = await w.call(`/admin/modules/${id}`, { method: 'POST', token: admin.token, body: { on } });
      assert.equal(r.status, 400, id);
      assert.match(r.body.errors[0], /needs its database update first/);
    }
  }
  const { readFileSync } = await import('node:fs');
  const { root } = await import('./helpers.mjs');
  const sql = readFileSync(root + 'migrations/0091_founder_feedback.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const s of sql.split(';').map((x) => x.trim()).filter(Boolean)) await w.db.prepare(s).run();
});

test('handle_choice off: the 30 days hold, as before', async () => {
  const m = await join('Gus Ives');
  assert.deepEqual(await rules(m), { choose: false, earlyFix: false });
  assert.equal((await change(m, 'gusives1')).status, 200);
  const again = await change(m, 'gusives2');
  assert.equal(again.status, 400);
  assert.match(again.body.errors[0], /^You can change your handle again on /);
});

test('handle_choice on: chosen once at sign-up, one early fix, then the 30 days; old links open the profile throughout', async () => {
  await turn('handle_choice', true);
  const m = await join('Nia Cole');
  assert.equal((await m.row()).handle, 'niacole');
  assert.deepEqual(await rules(m), { choose: true, earlyFix: true });
  // The same rules as Settings: format, reserved words, taken.
  const other = await join('Hal Jones');
  for (const bad of ['no', 'Bad Handle', 'admin', 'haljones']) assert.equal((await basics(m, bad)).status, 400, bad);
  assert.equal((await m.row()).handle, 'niacole', 'nothing saved');
  // Keeping the suggested one is not a change.
  assert.equal((await basics(m, 'niacole')).status, 200);
  assert.equal((await m.row()).handle_changed_at, null);
  assert.equal((await basics(m, 'niamakesfilms')).status, 200);
  let row = await m.row();
  assert.equal(row.handle, 'niamakesfilms');
  assert.ok(row.handle_changed_at);
  assert.equal(row.handle_early_fix_at, null);
  assert.deepEqual(await rules(m), { choose: false, earlyFix: true });
  assert.equal((await basics(m, 'niathird')).status, 400, 'only once in the setup steps');
  assert.equal((await basics(m, 'niamakesfilms')).status, 200, 'saving the step again is fine');
  // The early fix, once.
  assert.equal((await change(m, 'niacolefilms')).status, 200);
  row = await m.row();
  assert.equal(row.handle, 'niacolefilms');
  assert.ok(row.handle_early_fix_at);
  assert.deepEqual(await rules(m), { choose: false, earlyFix: false });
  assert.match((await change(m, 'niacolefour')).body.errors[0], /^You can change your handle again on /);
  // Both old addresses answer with the current handle, and nobody else can take them.
  for (const old of ['niacole', 'niamakesfilms']) assert.equal((await page(old)).profile.handle, 'niacolefilms', old);
  assert.equal((await change(other, 'niacole')).body.errors[0], 'That handle is taken.');
  // A change made 31 days ago needs no early fix, and doesn't use it up.
  await w.db.prepare('update profiles set handle_changed_at = ?2 where id = ?1').bind(other.id, new Date(Date.now() - 31 * 86400e3).toISOString()).run();
  assert.equal((await change(other, 'halshoots')).status, 200);
  assert.equal((await other.row()).handle_early_fix_at, null);
  await turn('handle_choice', false);
});
