// Call notifications (MSG-008; migrations/0099_messenger_call_push.sql). Switch messenger_call_push starts off. On: a member
// rung while their app is closed gets "X is calling you" through OneSignal at once, and "Missed call from X" in its place if
// nobody answers. Checked here with a pretend OneSignal: who gets one and who doesn't, the words, the limits, that an app
// already ringing gets none, and that OneSignal failing never touches the call. Nothing reaches the internet.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { settleCallPushes, CALL_WORDS } from '../src/callPush.js';

const ID = 'messenger_call_push';
const KEYS = { ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_API_KEY: 'os_v2_app_test' };
const BINDINGS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_REALTIME_APP_ID: 'f'.repeat(32), CLOUDFLARE_REALTIME_APP_SECRET: 'r'.repeat(40), ...KEYS };
let w; let n = 0; let sent = []; let reply = () => new Response('{"id":"x"}', { status: 200 });
const outside = async (req) => {
  const url = new URL(req.url);
  if (url.hostname !== 'api.onesignal.com') return new Response('no', { status: 404 });
  sent.push({ key: req.headers.get('authorization'), ...(await req.json()) });
  return reply();
};
async function person({ name, push = 1, language = null, trashed = null, at = w } = {}) {
  const id = crypto.randomUUID(); const k = ++n; const token = 'tok-cp' + String(k).padStart(4, '0') + 'q'.repeat(40);
  await at.db.batch([
    at.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, trashed_at) values (?1, ?2, ?3, ?4, 'member', '', ?5)").bind(id, `cp-${k}@example.test`, name ?? `Person ${k}`, `cpperson${k}`, trashed),
    at.db.prepare("insert into account_settings (profile_id, who_can_message, push_opt_in, language) values (?1, 'everyone', ?2, ?3)").bind(id, push, language),
    at.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name: name ?? `Person ${k}` };
}
const get = (who, path, at = w) => at.call(path, { token: who.token });
const post = (who, path, body = {}, at = w) => at.call(path, { method: 'POST', token: who.token, body });
const setSwitch = (id, on, at = w) => at.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const ALL = ['messages', 'messenger_chat_heads', 'messenger_group_calls', 'realtime_video', 'push_notifications', ID];
const ring = async (from, to, at = w) => { const r = await post(from, '/calls', { to: to.id, kind: 'voice' }, at); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.call; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits for what runs after the answer, then a little longer, so one too many would show. */
const pushes = async (count, ms = 3000) => { const end = Date.now() + ms; while (sent.length < count && Date.now() < end) await wait(25); await wait(250); return sent; };
const back = (ms) => new Date(Date.now() - ms).toISOString();
const sql = (q, ...b) => w.db.prepare(q).bind(...b).run();
const hangUp = (who, call) => post(who, `/calls/${call.id}/end`);
const env = () => ({ DB: w.db, ...KEYS });

before(async () => { w = await startWorker({ bindings: BINDINGS, outbound: outside }); });
after(async () => { await w.mf.dispose(); });
beforeEach(async () => { sent = []; reply = () => new Response('{"id":"x"}', { status: 200 }); for (const id of ALL) await setSwitch(id, true); });

test('it starts off, seeded by its migration, and off, or without its other switches, nothing is sent', async () => {
  const fresh = await startWorker({ bindings: BINDINGS, outbound: outside });
  try { assert.equal((await fresh.db.prepare('select enabled from community_modules where id = ?1').bind(ID).first()).enabled, 0); } finally { await fresh.mf.dispose(); }
  assert.ok(SEEDED_OFF.has(ID));
  for (const off of [ID, 'push_notifications']) {
    await setSwitch(off, false);
    const [a, b] = [await person(), await person()];
    await ring(a, b);
    assert.deepEqual(await pushes(1, 400), [], off);
    await setSwitch(off, true);
  }
  await sql('delete from community_modules where id = ?1', ID);
  const [a, b] = [await person(), await person()];
  await ring(a, b);
  assert.deepEqual(await pushes(1, 400), [], 'a missing row is off');
});

test('without the OneSignal keys the call rings and nothing is sent', async () => {
  const bare = await startWorker({ bindings: { ...BINDINGS, ONESIGNAL_API_KEY: '' }, outbound: outside });
  try {
    for (const id of ALL) await setSwitch(id, true, bare);
    const [a, b] = [await person({ at: bare }), await person({ at: bare })];
    assert.equal((await ring(a, b, bare)).status, 'ringing');
    assert.deepEqual(await pushes(1, 400), []);
  } finally { await bare.mf.dispose(); }
});

test('app closed: "is calling you" at once, urgent and short lived; hung up: "Missed call" in the same place', async () => {
  const [ana, b] = [await person({ name: 'Ana Reyes' }), await person()];
  const conv = crypto.randomUUID();
  await sql('insert into conversations (id, pair_key) values (?1, ?2)', conv, ana.id < b.id ? `${ana.id}:${b.id}` : `${b.id}:${ana.id}`);
  const call = await ring(ana, b);
  const [p] = await pushes(1);
  assert.equal(sent.length, 1);
  assert.deepEqual(p.include_aliases, { external_id: [b.id] });
  assert.equal(p.contents.en, 'Ana Reyes is calling you');
  assert.equal(p.key, 'Key os_v2_app_test');
  assert.equal(p.priority, 10); assert.equal(p.ttl, 45);
  assert.ok(p.web_push_topic.length <= 32);
  assert.match(p.url, new RegExp(`/messages/${conv}$`));
  assert.ok(!JSON.stringify(p).includes(call.id), 'the call’s id stays here');
  await hangUp(ana, call);
  const missed = (await pushes(2))[1];
  assert.equal(sent.length, 2);
  assert.equal(missed.contents.en, 'Missed call from Ana Reyes');
  assert.equal(missed.web_push_topic, p.web_push_topic, 'it replaces the first');
  assert.equal(missed.collapse_id, p.collapse_id);
  await settleCallPushes(env());
  assert.equal(sent.length, 2, 'said once');
});

test('answered or declined: no "Missed call"', async () => {
  for (const accept of [true, false]) {
    sent = [];
    const [a, b] = [await person(), await person()];
    const call = await ring(a, b);
    await pushes(1);
    assert.equal((await post(b, `/calls/${call.id}/answer`, { accept })).status, 200);
    await hangUp(a, call);
    await pushes(2, 500);
    assert.equal(sent.length, 1, accept ? 'answered' : 'declined');
  }
});

test('nobody answers and the caller’s browser is gone: the minute job says it was missed', async () => {
  const [a, b] = [await person({ name: 'Theo Marsh' }), await person({ language: 'es' })];
  const call = await ring(a, b);
  await pushes(1);
  assert.equal(sent[0].contents.en, 'Theo Marsh te está llamando');
  await (await w.mf.getWorker()).scheduled({ cron: '* * * * *' });
  assert.equal((await pushes(2, 300)).length, 1, 'still ringing');
  await sql('update messenger_calls set created_at = ?2 where id = ?1', call.id, back(60_000));
  await sql('update messenger_call_pushes set rung_at = ?2 where call_id = ?1', call.id, back(60_000));
  await (await w.mf.getWorker()).scheduled({ cron: '* * * * *' });
  assert.equal((await pushes(2))[1].contents.en, 'Llamada perdida de Theo Marsh');
});

test('who gets none: push off, calls turned off in Settings, or already rung three times by the same caller', async () => {
  const a = await person();
  await ring(a, await person({ push: 0 }));
  assert.deepEqual(await pushes(1, 400), []);
  const b = await person(); const c = await person();
  assert.equal((await get(b, '/push/config')).body.calls, true);
  assert.equal((await post(b, '/push/calls', { on: false })).status, 200);
  assert.equal((await get(b, '/push/config')).body.calls, false);
  await ring(c, b);
  assert.deepEqual(await pushes(1, 400), []);
  await setSwitch(ID, false);
  assert.equal('calls' in (await get(b, '/push/config')).body, false, 'the choice isn’t shown while the switch is off');
  await setSwitch(ID, true);
  const [d, e] = [await person(), await person()];
  for (let i = 0; i < 5; i++) { const call = await ring(d, e); await wait(300); await hangUp(d, call); await wait(300); }
  assert.equal(sent.filter((p) => p.contents.en.endsWith('is calling you')).length, 3);
});

test('the app is open: rung there, no push; opened a moment ago but closed now, the push follows', { timeout: 40_000 }, async () => {
  const [a, b, c, d] = [await person(), await person(), await person(), await person()];
  await get(b, '/calls/incoming'); await get(d, '/calls/incoming');
  await ring(a, b); await ring(c, d);
  assert.equal((await get(b, '/calls/incoming')).body.incoming.status, 'ringing');
  assert.deepEqual(await pushes(1, 1000), [], 'nothing at once');
  await pushes(1, 12_000);
  assert.deepEqual(sent.map((p) => p.include_aliases.external_id[0]), [d.id]);
});

test('a group invite rings by push too, from the person who added them', async () => {
  const [a, b, rosa] = [await person(), await person({ push: 0, name: 'Bo' }), await person()];
  const call = await ring(a, b);
  await post(b, `/calls/${call.id}/answer`, { accept: true });
  assert.equal((await post(b, `/calls/${call.id}/invite`, { ids: [rosa.id] })).status, 200);
  assert.equal((await pushes(1))[0].contents.en, 'Bo is calling you');
  // They don't pick up; the call goes on for the others.
  await sql('update messenger_call_people set rung_at = ?3 where call_id = ?1 and profile_id = ?2', call.id, rosa.id, back(60_000));
  await sql('update messenger_call_pushes set rung_at = ?2 where call_id = ?1', call.id, back(60_000));
  await settleCallPushesThere();
  assert.equal((await pushes(2))[1].contents.en, 'Missed call from Bo');
  assert.equal((await get(a, `/calls/${call.id}`)).body.call.status, 'accepted');
});
const settleCallPushesThere = async () => (await w.mf.getWorker()).scheduled({ cron: '* * * * *' });

test('OneSignal refusing or unreachable never touches the call', async () => {
  for (const bad of [() => new Response('{"errors":["no"]}', { status: 400 }), () => new Response('', { status: 503 }), () => { throw new Error('down'); }]) {
    reply = bad;
    const [a, b] = [await person(), await person()];
    const call = await ring(a, b);
    assert.equal((await get(b, '/calls/incoming')).body.incoming.id, call.id);
    assert.equal((await post(b, `/calls/${call.id}/answer`, { accept: true })).body.call.status, 'accepted');
    assert.equal((await hangUp(a, call)).body.call.status, 'ended');
  }
});

test('the words exist in every language and carry only the name', () => {
  for (const l of ['en', 'es', 'fr', 'pt']) for (const k of ['ring', 'missed']) assert.ok(CALL_WORDS[l][k]('Ana').includes('Ana'));
});
