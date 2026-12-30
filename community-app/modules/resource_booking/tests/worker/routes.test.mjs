// Resource booking (resource_booking) in the real Worker (Miniflare) with every migration applied: off until switched on,
// sharing a space, booking rules (notice, longest booking, 180 days, no overlap with an accepted booking), accept declining
// the overlapping requests, cancel, pause, who sees what (taken times only for others), blocks, the team's audited hide,
// the member limit, no money fields, and View as.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { resourceFields, utcMinute } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, 'community', '')")
    .bind(id, `rb${n}@example.test`, `Booker ${n}`, `rbbooker${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const R = '/m/resource-booking/resources';
const Q = '/m/resource-booking/requests';
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('resource_booking', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const base = Math.ceil(Date.now() / 3600e3) * 3600e3;
/** A UTC moment `h` hours from the next whole hour. */
const at = (h) => new Date(base + h * 3600e3).toISOString();
const studio = { name: 'Blackbox studio', kind: 'studio', area: 'Newark, NJ', capacity: 12, house_rules: 'No food on the floor.', usually_available: 'Weekends', min_notice_hours: 24, max_hours: 6 };
const share = async (who, body = studio) => (await post(who, R, body)).body.resource;

let boss; let mod; let ann; let ben; let cal;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin'); mod = await person('moderator'); ann = await person(); ben = await person(); cal = await person();
});
after(() => w?.mf.dispose());

test('checks what a member sends', () => {
  assert.match(resourceFields({ ...studio, kind: 'castle' }, { partial: false }).error, /kind of space/);
  assert.match(resourceFields({ ...studio, capacity: 0 }, { partial: false }).error, /1 to 500/);
  assert.match(resourceFields({ ...studio, max_hours: 100 }, { partial: false }).error, /1 to 72/);
  assert.deepEqual(resourceFields({ ...studio, capacity: null, min_notice_hours: undefined, max_hours: undefined }, { partial: false }).out.capacity, null);
  assert.equal(utcMinute('2027-01-09T14:30:45.123Z'), '2027-01-09T14:30:00.000Z');
  assert.equal(utcMinute('2027-01-09 14:30'), null);
});

test('with no switch row every route is 404 module_off, the Super Admin too; visitors are asked to sign in once on', async () => {
  for (const who of [ann, boss]) assert.equal((await get(who, R)).body.error, 'module_off');
  await switchTo(false);
  assert.equal((await get(ann, R)).status, 404);
  assert.equal((await get(boss, R)).status, 200);
  await switchTo(true);
  assert.equal((await get(null, R)).status, 401);
});

test('booking rules: notice, longest booking, 180 days, purpose, not your own', async () => {
  await switchTo(true);
  const made = await post(ann, R, { ...studio, price: 40 });
  assert.equal(made.status, 201);
  const res = made.body.resource;
  assert.equal('price' in res, false, 'no money fields exist');
  const book = (who, s, e, purpose = 'Table read') => post(who, `${R}/${res.id}/requests`, { starts_at: at(s), ends_at: at(e), purpose });
  assert.equal((await book(ann, 48, 50)).status, 409, 'not your own');
  assert.match((await book(ben, 2, 4)).body.errors[0], /24 hours ahead/);
  assert.match((await book(ben, 48, 56)).body.errors[0], /up to 6 hours/);
  assert.match((await book(ben, 24 * 200, 24 * 200 + 2)).body.errors[0], /180 days/);
  assert.equal((await book(ben, 50, 48)).status, 400);
  assert.equal((await book(ben, 48, 50, '  ')).status, 400);
  const ok = await book(ben, 48, 51);
  assert.deepEqual([ok.status, ok.body.status, ok.body.starts_at], [201, 'pending', at(48)]);
});

test('accepting a booking blocks that time, declines the overlapping requests, and others see only the taken time', async () => {
  await switchTo(true);
  const res = await share(ann, { ...studio, name: 'Edit bay 2', kind: 'edit_suite' });
  const b1 = await post(ben, `${R}/${res.id}/requests`, { starts_at: at(48), ends_at: at(51), purpose: 'Colour pass' });
  const c1 = await post(cal, `${R}/${res.id}/requests`, { starts_at: at(50), ends_at: at(52), purpose: 'Sound mix' });
  const c2 = await post(cal, `${R}/${res.id}/requests`, { starts_at: at(60), ends_at: at(62), purpose: 'Second pass' });
  assert.equal((await put(ben, `${Q}/${b1.body.id}`, { action: 'accept' })).status, 403, 'only the owner accepts');
  assert.equal((await put(ann, `${Q}/${b1.body.id}`, { action: 'accept' })).body.status, 'accepted');
  const owner = (await get(ann, `${R}/${res.id}`)).body;
  assert.deepEqual(owner.requests.map((r) => [r.purpose, r.status]), [['Colour pass', 'accepted'], ['Sound mix', 'declined'], ['Second pass', 'pending']]);
  assert.equal(owner.requests[1].decided_note, 'That time was booked by someone else.');
  const calView = (await get(cal, `${R}/${res.id}`)).body;
  assert.deepEqual(calView.taken, [{ starts_at: at(48), ends_at: at(51) }]);
  assert.ok(calView.requests.every((r) => r.mine), 'others see only their own requests');
  assert.equal(JSON.stringify(calView).includes('Colour pass'), false, 'nobody else sees what the booking is for');
  const clash = await post(cal, `${R}/${res.id}/requests`, { starts_at: at(49), ends_at: at(50), purpose: 'Try again' });
  assert.deepEqual([clash.status, clash.body.errors[0]], [409, 'That time is already booked. Pick another time.']);
  assert.equal((await post(cal, `${R}/${res.id}/requests`, { starts_at: at(51), ends_at: at(53), purpose: 'Right after' })).status, 201, 'touching ends is fine');
  assert.equal((await put(ann, `${Q}/${c2.body.id}`, { action: 'decline', note: 'Away that day' })).body.status, 'declined');
  assert.equal(c1.status, 201);
});

test('cancelling: the booker any time before it ends; the owner with a reason; my bookings lists them', async () => {
  await switchTo(true);
  const res = await share(ann, { ...studio, name: 'Rehearsal room A', kind: 'rehearsal_room' });
  const b = await post(ben, `${R}/${res.id}/requests`, { starts_at: at(72), ends_at: at(74), purpose: 'Blocking' });
  await put(ann, `${Q}/${b.body.id}`, { action: 'accept' });
  assert.equal((await put(ann, `${Q}/${b.body.id}`, { action: 'cancel' })).status, 400, 'the owner says why');
  assert.equal((await put(cal, `${Q}/${b.body.id}`, { action: 'cancel' })).status, 404, 'a stranger can’t');
  assert.equal((await put(ann, `${Q}/${b.body.id}`, { action: 'cancel', note: 'Leak in the roof' })).body.status, 'cancelled');
  const mine = (await get(ben, `${Q}/mine`)).body;
  const row = mine.upcoming.find((x) => x.id === b.body.id);
  assert.deepEqual([row.status, row.decided_note, row.resource.name], ['cancelled', 'Leak in the roof', 'Rehearsal room A']);
  const b2 = await post(ben, `${R}/${res.id}/requests`, { starts_at: at(80), ends_at: at(82), purpose: 'Again' });
  assert.equal((await put(ben, `${Q}/${b2.body.id}`, { action: 'cancel' })).body.status, 'cancelled');
});

test('pause stops new requests, archive declines open ones; only the owner changes it', async () => {
  await switchTo(true);
  const res = await share(ann, { ...studio, name: 'Sound booth', kind: 'sound_booth' });
  const open = await post(ben, `${R}/${res.id}/requests`, { starts_at: at(90), ends_at: at(91), purpose: 'VO' });
  assert.equal((await put(ben, `${R}/${res.id}`, { status: 'paused' })).status, 403);
  assert.equal((await put(ann, `${R}/${res.id}`, { status: 'paused' })).body.resource.status, 'paused');
  assert.equal((await post(cal, `${R}/${res.id}/requests`, { starts_at: at(95), ends_at: at(96), purpose: 'VO' })).status, 409);
  assert.equal((await put(ann, `${Q}/${open.body.id}`, { action: 'accept' })).status, 409, 'open it again first');
  assert.ok(!(await get(cal, R)).body.resources.some((r) => r.id === res.id), 'paused ones are off the list');
  assert.equal((await get(cal, `${R}/${res.id}`)).status, 200, 'but still open by link');
  assert.equal((await post(ann, `${R}/${res.id}/archive`, { archived: true })).body.status, 'archived');
  assert.equal((await get(cal, `${R}/${res.id}`)).status, 404);
  assert.equal((await get(ben, `${Q}/mine`)).body.upcoming.find((x) => x.id === open.body.id).status, 'declined');
  assert.equal((await post(ann, `${R}/${res.id}/archive`, { archived: false })).body.status, 'paused');
});

test('a block hides each member’s spaces from the other and stops bookings', async () => {
  await switchTo(true);
  const dee = await person(); const eli = await person();
  const res = await share(dee, { ...studio, name: 'Dee’s loft' });
  const r = await post(eli, `${R}/${res.id}/requests`, { starts_at: at(100), ends_at: at(101), purpose: 'Shoot' });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(dee.id, eli.id).run();
  assert.equal((await get(eli, `${R}/${res.id}`)).status, 404);
  assert.equal((await post(eli, `${R}/${res.id}/requests`, { starts_at: at(102), ends_at: at(103), purpose: 'x' })).status, 404);
  assert.equal((await get(dee, `${R}/${res.id}`)).body.requests.length, 0);
  assert.equal((await put(dee, `${Q}/${r.body.id}`, { action: 'accept' })).status, 409);
});

test('a moderator hides a space with a reason, audited; shown again it goes back to how it was', async () => {
  await switchTo(true);
  const res = await share(ann, { ...studio, name: 'Odd listing' });
  assert.equal((await post(ben, `${R}/${res.id}/hide`, { hidden: true, reason: 'no' })).status, 403);
  assert.equal((await post(mod, `${R}/${res.id}/hide`, { hidden: true, reason: 'Asks for a deposit by wire' })).body.status, 'hidden');
  const audit = (await w.db.prepare("select actor_id, action from audit_log where target_kind = 'resource_booking_resource' and target_id = ?1").bind(res.id).all()).results;
  assert.deepEqual(audit.map((a) => [a.actor_id, a.action]), [[mod.id, 'resource_booking_hide']]);
  assert.equal((await get(ben, `${R}/${res.id}`)).status, 404);
  assert.equal((await get(ann, `${R}/${res.id}`)).body.resource.hidden_reason, 'Asks for a deposit by wire');
  assert.equal((await put(ann, `${R}/${res.id}`, { name: 'Renamed' })).status, 409);
  assert.equal((await post(boss, `${R}/${res.id}/hide`, { hidden: false })).body.status, 'active');
  await put(ann, `${R}/${res.id}`, { status: 'paused' });
  await post(mod, `${R}/${res.id}/hide`, { hidden: true, reason: 'Second look' });
  assert.equal((await post(mod, `${R}/${res.id}/hide`, { hidden: false })).body.status, 'paused', 'a paused one comes back paused');
});

test('a member can share up to 10 live spaces; View as is look-only', async () => {
  await switchTo(true);
  const fay = await person();
  await w.db.batch(Array.from({ length: 10 }, (_, i) => w.db.prepare("insert into resource_booking_resources (id, owner_id, name, kind, area) values (?1, ?2, 'Room', 'other', 'Newark')")
    .bind(`res-${String(i).padStart(12, 'f')}`, fay.id)));
  const r = await post(fay, R, studio);
  assert.deepEqual([r.status, r.body.errors[0].includes('10')], [409, true]);
  await w.db.prepare("insert into community_modules (id, enabled) values ('view_as', 1) on conflict (id) do update set enabled = 1").run();
  assert.equal((await w.call(R, { method: 'POST', token: boss.token, body: studio, headers: { 'X-View-As': 'community' } })).status, 403);
});
