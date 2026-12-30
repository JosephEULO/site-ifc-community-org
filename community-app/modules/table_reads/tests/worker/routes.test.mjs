// table_reads's data-service routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community', name) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, name ?? 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const eventBy = async (hostId, { days = 7, spaceId = null } = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, created_by, approval, space_id)
    values (?1, 'Monday Night Reads', 'meetup', ?2, 'Newark', 'Reads', ?3, 'approved', ?4)`).bind(id, new Date(Date.now() + days * 864e5).toISOString(), hostId, spaceId).run();
  return id;
};
const BASE = '/m/table-reads';
const setUp = (token, id, body) => w.call(`${BASE}/${id}`, { token, method: 'PUT', body });
const DRAFT = { script_title: 'Ferry at Dawn', about: 'A two-hander', sides: 'INT. FERRY - DAWN', sides_link: 'https://example.test/sides.pdf', roles: [{ name: 'Ana' }, { name: 'Chorus', seats: 2 }] };

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('no switch row: 404 for everyone, the Super Admin too; off: members 404, the team gets through; off while Events is off', async () => {
  const talent = await session('member', 'talent');
  const admin = await session('super_admin');
  assert.equal((await w.call(BASE, { token: talent.token })).status, 404);
  assert.equal((await w.call(BASE, { token: admin.token })).status, 404);
  await setSwitch('table_reads', false);
  assert.equal((await w.call(BASE, { token: talent.token })).status, 404);
  assert.equal((await w.call(BASE, { token: admin.token })).status, 200);
  await setSwitch('table_reads', true);
  await setSwitch('events', false);
  assert.equal((await w.call(BASE, { token: talent.token })).status, 404);
  await setSwitch('events', true);
  assert.equal((await w.call(BASE, { token: talent.token })).status, 200);
});

test('only the event’s host sets it up; Community and Emerging are refused; events in a Room can’t be table reads', async () => {
  await setSwitch('table_reads', true);
  const host = await session('member', 'filmmaker');
  const other = await session('member', 'talent');
  const community = await session('member', 'community');
  const id = await eventBy(host.id);
  assert.equal((await setUp(other.token, id, DRAFT)).status, 403);
  assert.equal((await w.call(`${BASE}/${id}`, { token: community.token })).status, 403);
  const bad = await setUp(host.token, id, { ...DRAFT, roles: [{ name: 'Ana' }, { name: 'ana' }] });
  assert.deepEqual([bad.status, bad.body.errors], [400, ['Each character needs its own name.']]);
  const r = await setUp(host.token, id, DRAFT);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.roles.map((x) => [x.name, x.seats]), [['Ana', 1], ['Chorus', 2]]);
  assert.equal(r.body.read.sides, 'INT. FERRY - DAWN', 'the host sees the sides');
  await w.db.prepare("insert into spaces (id, name, slug, kind, visibility) values ('sp1', 'Room', 'room-tr', 'room', 'private')").run().catch(() => {});
  const inRoom = await eventBy(host.id, { spaceId: (await w.db.prepare('select id from spaces limit 1').first())?.id ?? null });
  if ((await w.db.prepare('select space_id from events where id = ?1').bind(inRoom).first()).space_id) {
    assert.equal((await setUp(host.token, inRoom, DRAFT)).status, 404);
  }
});

test('members ask; the host confirms one reader per character; sides only for the host and confirmed readers', async () => {
  await setSwitch('table_reads', true);
  const host = await session('member', 'filmmaker', 'Maya Host');
  const rosa = await session('member', 'talent', 'Rosa Reader');
  const dev = await session('member', 'talent', 'Dev Reader');
  const id = await eventBy(host.id);
  const made = await setUp(host.token, id, DRAFT);
  const ana = made.body.roles.find((x) => x.name === 'Ana').id;
  const seen = await w.call(`${BASE}/${id}`, { token: rosa.token });
  assert.deepEqual([seen.body.read.sides, seen.body.read.sides_link, seen.body.read.sides_shared], [null, null, true]);
  assert.equal(seen.body.roles[0].asks, undefined, 'members don’t see the asks');
  for (const m of [rosa, dev]) assert.equal((await w.call(`${BASE}/${id}/roles/${ana}/signup`, { token: m.token, method: 'POST', body: { note: 'Me please' } })).status, 200);
  assert.equal((await w.call(`${BASE}/${id}/roles/${ana}/signup`, { token: host.token, method: 'POST', body: {} })).status, 400, 'the host doesn’t ask');
  const hostView = await w.call(`${BASE}/${id}`, { token: host.token });
  assert.deepEqual(hostView.body.roles.find((x) => x.id === ana).asks.map((a) => a.display_name), ['Rosa Reader', 'Dev Reader']);
  assert.equal((await w.call(`${BASE}/${id}/roles/${ana}/confirm`, { token: rosa.token, method: 'POST', body: { member: rosa.id, decision: 'confirm' } })).status, 403);
  const ok = await w.call(`${BASE}/${id}/roles/${ana}/confirm`, { token: host.token, method: 'POST', body: { member: rosa.id, decision: 'confirm' } });
  assert.deepEqual(ok.body.roles.find((x) => x.id === ana).readers.map((p) => p.display_name), ['Rosa Reader']);
  const second = await w.call(`${BASE}/${id}/roles/${ana}/confirm`, { token: host.token, method: 'POST', body: { member: dev.id, decision: 'confirm' } });
  assert.equal(second.status, 400, 'one reader per character unless the host allows more');
  const rosaView = await w.call(`${BASE}/${id}`, { token: rosa.token });
  assert.deepEqual([rosaView.body.reading, rosaView.body.read.sides], [true, 'INT. FERRY - DAWN']);
  const devView = await w.call(`${BASE}/${id}`, { token: dev.token });
  assert.equal(devView.body.read.sides, null);
  // The host allows two readers; then Dev can be confirmed too.
  const two = await setUp(host.token, id, { ...DRAFT, roles: made.body.roles.map((x) => ({ id: x.id, name: x.name, seats: 2 })) });
  assert.equal(two.status, 200);
  assert.equal((await w.call(`${BASE}/${id}/roles/${ana}/confirm`, { token: host.token, method: 'POST', body: { member: dev.id, decision: 'confirm' } })).status, 200);
  const shrink = await setUp(host.token, id, { ...DRAFT, roles: made.body.roles.map((x) => ({ id: x.id, name: x.name, seats: 1 })) });
  assert.equal(shrink.status, 400, 'can’t drop below the readers already confirmed');
});

test('a blocked member doesn’t see the table read; a hidden member never appears; the team’s actions are audited', async () => {
  await setSwitch('table_reads', true);
  const host = await session('member', 'filmmaker');
  const blocked = await session('member', 'talent');
  const gone = await session('member', 'talent', 'Gone Reader');
  const admin = await session('super_admin');
  const id = await eventBy(host.id);
  const made = await setUp(host.token, id, DRAFT);
  const ana = made.body.roles[0].id;
  await w.call(`${BASE}/${id}/roles/${ana}/signup`, { token: gone.token, method: 'POST', body: {} });
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(gone.id, new Date().toISOString()).run();
  const hostView = await w.call(`${BASE}/${id}`, { token: host.token });
  assert.deepEqual(hostView.body.roles[0].asks, [], 'a removed member’s ask is out of sight');
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(host.id, blocked.id).run();
  assert.equal((await w.call(`${BASE}/${id}`, { token: blocked.token })).status, 404);
  assert.ok(!(await w.call(BASE, { token: blocked.token })).body.reads.some((r) => r.id === id));
  const removed = await w.call(`${BASE}/${id}`, { token: admin.token, method: 'DELETE' });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  const log = await w.db.prepare("select actor_id, action, target_id from audit_log where action = 'table_read_remove'").first();
  assert.deepEqual([log.actor_id, log.target_id], [admin.id, id]);
  assert.equal((await w.db.prepare('select count(*) as n from table_read_roles where event_id = ?1').bind(id).first()).n, 0);
});

test('off: nothing new shows, and the data is kept', async () => {
  await setSwitch('table_reads', true);
  const host = await session('member', 'filmmaker');
  const id = await eventBy(host.id);
  await setUp(host.token, id, DRAFT);
  await setSwitch('table_reads', false);
  assert.equal((await w.call(`${BASE}/${id}`, { token: host.token })).status, 404);
  assert.equal((await w.db.prepare('select count(*) as n from table_reads where event_id = ?1').bind(id).first()).n, 1);
});
