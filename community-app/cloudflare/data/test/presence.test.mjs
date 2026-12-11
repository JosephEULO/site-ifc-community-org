// Who's online on the data service (piece 4): the presence Durable Object, with the data service's own session.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
const ORIGIN = 'https://ifc-staging.pages.dev';
const ANA = '44444444-4444-4444-8444-000000000001';
const TOKEN = 'presence' + 'p'.repeat(40);

before(async () => {
  w = await startWorker({ durableObjects: { PRESENCE: 'PresenceRoom' } });
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, location) values (?1, 'ana@example.test', 'Ana Reyes', 'anareyes', '')").bind(ANA),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(TOKEN), ANA, new Date(Date.now() + 86400e3).toISOString()),
  ]);
});
after(() => w?.mf.dispose());

async function open(protocols, origin = ORIGIN) {
  const res = await w.mf.dispatchFetch('https://data.local/presence', { headers: { Upgrade: 'websocket', Origin: origin, 'Sec-WebSocket-Protocol': protocols.join(', ') } });
  if (res.status !== 101) return { status: res.status };
  const ws = res.webSocket;
  const lists = [];
  let wake = () => {};
  ws.addEventListener('message', (e) => { if (e.data !== 'pong') { lists.push(JSON.parse(e.data)); wake(); } });
  ws.accept();
  const next = async (count) => { while (lists.length < count) await new Promise((r) => { wake = r; setTimeout(r, 2000); }); return lists[count - 1]; };
  return { status: 101, ws, next, protocol: res.headers.get('Sec-WebSocket-Protocol') };
}

test('only the app’s own pages connect, and plain requests are turned away', async () => {
  assert.equal((await open(['ifc-presence'], 'https://elsewhere.example')).status, 403);
  assert.equal((await w.call('/presence')).status, 426);
});

test('a member with a session is listed only while their switch is on; a visitor sees the list but is never on it', async () => {
  const visitor = await open(['ifc-presence']);
  assert.equal(visitor.status, 101);
  assert.equal(visitor.protocol, 'ifc-presence');
  assert.deepEqual((await visitor.next(1)).ids, []);
  visitor.ws.send(JSON.stringify({ type: 'show', on: true }));

  const ana = await open(['ifc-presence', TOKEN]);
  assert.deepEqual((await ana.next(1)).ids, [], 'not listed until the switch is on');
  ana.ws.send(JSON.stringify({ type: 'show', on: true }));
  assert.deepEqual((await visitor.next(2)).ids, [ANA]);
  ana.ws.send(JSON.stringify({ type: 'show', on: false }));
  assert.deepEqual((await visitor.next(3)).ids, []);

  const stranger = await open(['ifc-presence', 'x'.repeat(48)]);
  stranger.ws.send(JSON.stringify({ type: 'show', on: true }));
  assert.deepEqual((await stranger.next(1)).ids, [], 'an unknown session is a visitor');
  for (const s of [visitor, ana, stranger]) s.ws.close(1000, 'bye');
});
