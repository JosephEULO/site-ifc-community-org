// table_reads end to end over HTTP: a host turns an event into a table read, a performer asks for a character, the host
// confirms, and the performer then sees the sides. (No browser runner here; the pages are covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

const person = async (name, handle, tier) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, 'member', ?5)").bind(id, `${handle}@example.test`, name, handle, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};

test('host, performer and sides, from switched off to a cast read', async () => {
  const maya = await person('Maya Okafor', 'mayaokafor', 'filmmaker');
  const rosa = await person('Rosa Vega', 'rosavega', 'talent');
  const ev = crypto.randomUUID();
  await w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, created_by, approval)
    values (?1, 'Monday Night Reads', 'meetup', ?2, 'Online', 'Reads', ?3, 'approved')`).bind(ev, new Date(Date.now() + 3 * 864e5).toISOString(), maya.id).run();
  assert.equal((await w.call('/m/table-reads', { token: rosa.token })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('table_reads', 1)").run();
  assert.equal((await w.call('/m/table-reads')).status, 401);
  const mine = await w.call('/m/table-reads', { token: maya.token });
  assert.deepEqual(mine.body.my_events.map((e) => e.id), [ev]);
  const made = await w.call(`/m/table-reads/${ev}`, { token: maya.token, method: 'PUT', body: { script_title: 'Ferry at Dawn', sides: 'INT. FERRY - DAWN', roles: [{ name: 'Ana' }] } });
  const role = made.body.roles[0].id;
  const list = await w.call('/m/table-reads', { token: rosa.token });
  assert.deepEqual(list.body.reads.map((r) => [r.script_title, r.open]), [['Ferry at Dawn', 1]]);
  await w.call(`/m/table-reads/${ev}/roles/${role}/signup`, { token: rosa.token, method: 'POST', body: { note: 'I’d love to' } });
  await w.call(`/m/table-reads/${ev}/roles/${role}/confirm`, { token: maya.token, method: 'POST', body: { member: rosa.id, decision: 'confirm' } });
  const seen = await w.call(`/m/table-reads/${ev}`, { token: rosa.token });
  assert.deepEqual([seen.body.roles[0].mine, seen.body.read.sides], ['confirmed', 'INT. FERRY - DAWN']);
  assert.equal((await w.call('/m/table-reads', { token: rosa.token })).body.reads[0].open, 0);
});
