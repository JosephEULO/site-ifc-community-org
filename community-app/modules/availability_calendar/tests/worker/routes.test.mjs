// availability_calendar's data-service routes in the real Worker (Miniflare), with every migration applied.
// Made-up people only (example.test addresses).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community', extra = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, extra.name ?? 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const put = (token, ranges) => w.call('/m/availability-calendar/me', { token, method: 'PUT', body: { ranges } });
const list = async (who) => {
    await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('actor', 'Actor', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id) values ('actor', 'Actor', 'actor')").run();
  await w.db.prepare('insert or ignore into profile_roles (profile_id, role_id, rank) values (?1, ?2, 1)').bind(who.id, 'actor').run();
  await w.db.prepare("insert into talent_listings (profile_id, listed, headline) values (?1, 1, 'Actor, NJ')").bind(who.id).run();
};

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('no switch row: 404 for everyone, the Super Admin too; off with a row: members 404, the team gets through', async () => {
  const talent = await session('member', 'talent');
  const admin = await session('super_admin');
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).status, 404);
  assert.equal((await w.call('/m/availability-calendar/me', { token: admin.token })).status, 404);
  await setSwitch('availability_calendar', false);
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).status, 404);
  assert.equal((await w.call('/m/availability-calendar/me', { token: admin.token })).status, 200);
});

test('off while its parent, Actors & Crew, is off', async () => {
  await setSwitch('availability_calendar', true);
  await setSwitch('talent', false);
  const talent = await session('member', 'talent');
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).status, 404);
  await setSwitch('talent', true);
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).status, 200);
});

test('on: Talent saves ranges; overlaps merge, Booked wins, ended ranges drop off; Community and Emerging are refused', async () => {
  await setSwitch('availability_calendar', true);
  const community = await session('member', 'community');
  const emerging = await session('member', 'storyteller');
  const talent = await session('member', 'talent');
  assert.equal((await put(community.token, [])).status, 403);
  assert.equal((await w.call('/m/availability-calendar/me', { token: emerging.token })).status, 403);
  const r = await put(talent.token, [
    { starts_on: day(2), ends_on: day(6), state: 'available' },
    { starts_on: day(5), ends_on: day(10), state: 'available' },
    { starts_on: day(7), ends_on: day(7), state: 'booked', note: '  Shoot  ' },
    { starts_on: day(-20), ends_on: day(-10), state: 'available' },
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.ranges, [
    { starts_on: day(2), ends_on: day(6), state: 'available', note: '' },
    { starts_on: day(7), ends_on: day(7), state: 'booked', note: 'Shoot' },
    { starts_on: day(8), ends_on: day(10), state: 'available', note: '' },
  ]);
  const bad = await put(talent.token, [{ starts_on: day(5), ends_on: day(3), state: 'available' }]);
  assert.deepEqual([bad.status, bad.body.errors], [400, ['Each range starts before it ends.']]);
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).body.ranges.length, 3, 'a refused save changes nothing');
});

test('a summary: listed members only; others see free dates only, never notes or Booked; out-of-sight members 404', async () => {
  await setSwitch('availability_calendar', true);
  const talent = await session('member', 'talent');
  const viewer = await session('member', 'community');
  await put(talent.token, [{ starts_on: day(3), ends_on: day(4), state: 'available', note: 'Free after my surgery' }, { starts_on: day(6), ends_on: day(9), state: 'booked', note: 'Away in Ohio' }]);
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: viewer.token })).status, 404, 'not listed in Actors & Crew');
  await list(talent);
  const s = await w.call(`/m/availability-calendar/member/${talent.id}`, { token: viewer.token });
  assert.equal(s.status, 200);
  assert.deepEqual(s.body, { next_available: day(3), ranges: [{ starts_on: day(3), ends_on: day(4), state: 'available' }] });
  const own = await w.call(`/m/availability-calendar/member/${talent.id}`, { token: talent.token });
  assert.equal(own.body.ranges.length, 2, 'the member sees their own dates in full');
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`)).status, 401);
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(talent.id).run();
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: viewer.token })).status, 404, 'their own level no longer includes it');
  await w.db.prepare("update profiles set tier = 'talent' where id = ?1").bind(talent.id).run();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(talent.id, viewer.id).run();
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: viewer.token })).status, 404);
  const other = await session('member', 'community');
  await w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'hibernated', ?2)").bind(talent.id, new Date().toISOString()).run();
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: other.token })).status, 404);
  await w.db.prepare('delete from member_status where profile_id = ?1').bind(talent.id).run();
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(talent.id, new Date().toISOString()).run();
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: other.token })).status, 404);
});

test('date search: Creator and Studio only; returns listed members free on every day asked, never hidden ones', async () => {
  await setSwitch('availability_calendar', true);
  const free = await session('member', 'talent', { name: 'Free Actor' });
  const busy = await session('member', 'talent', { name: 'Busy Actor' });
  const hidden = await session('member', 'talent', { name: 'Hidden Actor' });
  for (const m of [free, busy, hidden]) await list(m);
  await put(free.token, [{ starts_on: day(10), ends_on: day(20), state: 'available' }]);
  await put(busy.token, [{ starts_on: day(10), ends_on: day(20), state: 'available' }, { starts_on: day(12), ends_on: day(12), state: 'booked' }]);
  await put(hidden.token, [{ starts_on: day(10), ends_on: day(20), state: 'available' }]);
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(hidden.id, new Date().toISOString()).run();
  const talent = await session('member', 'talent');
  const creator = await session('member', 'filmmaker');
  const studio = await session('member', 'studio');
  const q = `/m/availability-calendar/search?from=${day(11)}&to=${day(13)}`;
  assert.equal((await w.call(q, { token: talent.token })).status, 403, 'Talent can mark dates but not search by them');
  for (const who of [creator, studio]) {
    const r = await w.call(q, { token: who.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.people.map((p) => p.display_name), ['Free Actor']);
  }
  const crew = await w.call(`${q}&side=crew`, { token: creator.token });
  assert.deepEqual(crew.body.people, [], 'the actors aren’t on the Crew side');
  assert.equal((await w.call(`/m/availability-calendar/search?from=${day(13)}&to=${day(11)}`, { token: creator.token })).status, 400);
  assert.equal((await w.call(`/m/availability-calendar/search?from=${day(-3)}&to=${day(1)}`, { token: creator.token })).status, 400);
});

test('off again: the routes refuse and the dates are kept', async () => {
  await setSwitch('availability_calendar', true);
  const talent = await session('member', 'talent');
  await put(talent.token, [{ starts_on: day(3), ends_on: day(4), state: 'booked' }]);
  await setSwitch('availability_calendar', false);
  assert.equal((await w.call('/m/availability-calendar/me', { token: talent.token })).status, 404);
  const kept = await w.db.prepare('select count(*) as n from availability_ranges where profile_id = ?1').bind(talent.id).first();
  assert.equal(kept.n, 1);
});

test('the team reads summaries and searches too', async () => {
  await setSwitch('availability_calendar', true);
  const talent = await session('member', 'talent', { name: 'Team Seen' });
  await list(talent);
  await put(talent.token, [{ starts_on: day(30), ends_on: day(31), state: 'available' }]);
  const mod = await session('moderator');
  assert.equal((await w.call(`/m/availability-calendar/member/${talent.id}`, { token: mod.token })).status, 200);
  const r = await w.call(`/m/availability-calendar/search?from=${day(30)}&to=${day(31)}`, { token: mod.token });
  assert.deepEqual([r.status, r.body.people.map((p) => p.display_name)], [200, ['Team Seen']]);
});
