// Gear exchange (gear_exchange) in the real Worker (Miniflare) with every migration applied: off until switched on, listing
// gear, requests (dates for a loan), accept (lent until the last day, other requests declined), returned, give and swap,
// cancel, who sees which requests, blocks, the team's audited hide, the member limit, no money fields, and View as.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { itemFields } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, 'community', '')")
    .bind(id, `ge${n}@example.test`, `Grip ${n}`, `gegrip${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle: `gegrip${n}` };
}
const I = '/m/gear-exchange/items';
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('gear_exchange', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const light = { title: 'Aputure 300d with stand', category: 'lighting', offer: 'lend', condition: 'good', area: 'Elizabeth, NJ', description: 'Bowens mount.' };
const list = async (who, body = light) => (await post(who, I, body)).body.item;

let boss; let mod; let ann; let ben; let cal;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin'); mod = await person('moderator'); ann = await person(); ben = await person(); cal = await person();
});
after(() => w?.mf.dispose());

test('checks what a member sends', () => {
  assert.match(itemFields({ ...light, title: 'ab' }, { partial: false }).error, /at least 3/);
  assert.match(itemFields({ ...light, offer: 'sell' }, { partial: false }).error, /lend it, give it away or swap/);
  assert.match(itemFields({ ...light, category: 'drone' }, { partial: false }).error, /kind of gear/);
  assert.deepEqual(itemFields({ title: '  New  name ' }, { partial: true }).out, { title: 'New name' });
});

test('with no switch row every route is 404 module_off, the Super Admin too; visitors are asked to sign in once on', async () => {
  for (const who of [ann, boss]) assert.equal((await get(who, I)).body.error, 'module_off');
  await switchTo(false);
  assert.equal((await get(ann, I)).status, 404);
  assert.equal((await get(boss, I)).status, 200);
  await switchTo(true);
  assert.equal((await get(null, I)).status, 401);
});

test('a loan: request with days, owner accepts, gear is lent until the last day, other requests declined, then returned', async () => {
  await switchTo(true);
  const made = await post(ann, I, { ...light, price: 50, deposit: 100 });
  assert.equal(made.status, 201);
  const item = made.body.item;
  assert.equal('price' in item || 'deposit' in item, false, 'no money fields exist');
  assert.ok((await get(ben, I)).body.items.some((x) => x.id === item.id));
  assert.equal((await post(ann, `${I}/${item.id}/requests`, { message: 'Mine?' })).status, 409, 'not your own gear');
  assert.equal((await post(ben, `${I}/${item.id}/requests`, { message: 'For a short' })).status, 400, 'a loan needs days');
  assert.equal((await post(ben, `${I}/${item.id}/requests`, { message: 'x', wanted_from: day(-1), wanted_to: day(2) })).status, 400, 'not in the past');
  assert.equal((await post(ben, `${I}/${item.id}/requests`, { message: 'x', wanted_from: day(5), wanted_to: day(2) })).status, 400, 'last day after first');
  const benReq = await post(ben, `${I}/${item.id}/requests`, { message: 'For my short on Saturday', wanted_from: day(3), wanted_to: day(5) });
  assert.equal(benReq.status, 201);
  assert.equal((await post(ben, `${I}/${item.id}/requests`, { message: 'Again', wanted_from: day(3), wanted_to: day(5) })).status, 409, 'one open request each');
  const calReq = await post(cal, `${I}/${item.id}/requests`, { message: 'Music video', wanted_from: day(4), wanted_to: day(6) });

  // Who sees which requests.
  assert.equal((await get(ann, `${I}/${item.id}`)).body.requests.length, 2);
  const benView = (await get(ben, `${I}/${item.id}`)).body.requests;
  assert.deepEqual(benView.map((r) => [r.mine, r.message]), [[true, 'For my short on Saturday']]);

  assert.equal((await put(ben, `/m/gear-exchange/requests/${benReq.body.id}`, { action: 'accept' })).status, 403, 'only the owner accepts');
  assert.equal((await put(cal, `/m/gear-exchange/requests/${benReq.body.id}`, { action: 'cancel' })).status, 404, 'a stranger can’t see it');
  const ok = await put(ann, `/m/gear-exchange/requests/${benReq.body.id}`, { action: 'accept' });
  assert.deepEqual(ok.body, { id: benReq.body.id, status: 'accepted', item_status: 'lent' });
  const after1 = (await get(ann, `${I}/${item.id}`)).body;
  assert.deepEqual([after1.item.status, after1.item.lent_until], ['lent', day(5)]);
  assert.equal(after1.requests.find((r) => r.id === calReq.body.id).status, 'declined');
  assert.ok(!(await get(cal, I)).body.items.some((x) => x.id === item.id), 'lent gear is off the available list');
  assert.equal((await post(ann, `${I}/${item.id}/archive`, { archived: true })).status, 409, 'mark it returned first');

  assert.equal((await put(ann, `/m/gear-exchange/requests/${benReq.body.id}`, { action: 'returned' })).body.item_status, 'available');
  assert.equal((await get(cal, `${I}/${item.id}`)).body.item.status, 'available');
  const sent = (await get(ben, '/m/gear-exchange/requests/mine')).body.requests;
  assert.deepEqual(sent.map((r) => [r.item.title, r.status]), [['Aputure 300d with stand', 'returned']]);
});

test('a give-away is given once accepted; a swap shows what is wanted; the sender cancels an open request', async () => {
  await switchTo(true);
  const box = await list(ann, { ...light, title: 'Box of gels', offer: 'give', category: 'lighting' });
  const r = await post(ben, `${I}/${box.id}/requests`, { message: 'I’d love these' });
  assert.equal(r.body.wanted_from, null);
  assert.equal((await put(ann, `/m/gear-exchange/requests/${r.body.id}`, { action: 'accept' })).body.item_status, 'given');
  assert.equal((await get(cal, `${I}/${box.id}`)).status, 404, 'given gear is gone for others');
  assert.equal((await put(ann, `${I}/${box.id}`, { title: 'Changed' })).status, 409);

  const swap = await list(ann, { ...light, title: 'Zoom H5 recorder', offer: 'swap', category: 'audio', swap_wanted: 'A shotgun mic' });
  assert.equal(swap.swap_wanted, 'A shotgun mic');
  const lend = await list(ann, { ...light, title: 'Spare tripod', category: 'grip', swap_wanted: 'ignored for a loan' });
  assert.equal(lend.swap_wanted, '');
  const c = await post(cal, `${I}/${swap.id}/requests`, { message: 'I have a Rode NTG' });
  assert.equal((await put(ann, `/m/gear-exchange/requests/${c.body.id}`, { action: 'cancel' })).status, 403, 'the owner declines instead');
  assert.equal((await put(cal, `/m/gear-exchange/requests/${c.body.id}`, { action: 'cancel' })).body.status, 'cancelled');
  assert.equal((await put(ann, `/m/gear-exchange/requests/${c.body.id}`, { action: 'accept' })).status, 409);
});

test('only the owner changes or archives; archiving declines open requests; archived gear is theirs alone', async () => {
  await switchTo(true);
  const item = await list(ann, { ...light, title: 'Old monitor', category: 'monitor', offer: 'give' });
  const r = await post(ben, `${I}/${item.id}/requests`, { message: 'Please' });
  assert.equal((await put(ben, `${I}/${item.id}`, { title: 'Mine' })).status, 403);
  assert.equal((await put(ann, `${I}/${item.id}`, { title: 'Old 7 inch monitor' })).body.item.title, 'Old 7 inch monitor');
  assert.equal((await post(ann, `${I}/${item.id}/archive`, { archived: true })).body.status, 'archived');
  assert.equal((await get(ben, `${I}/${item.id}`)).status, 404);
  assert.ok((await get(ann, `${I}?mine=1`)).body.items.some((x) => x.id === item.id && x.status === 'archived'));
  assert.equal((await get(ben, '/m/gear-exchange/requests/mine')).body.requests.find((x) => x.id === r.body.id).status, 'declined');
});

test('a block hides each member’s gear from the other and stops requests; an old request can’t be accepted', async () => {
  await switchTo(true);
  const dee = await person(); const eli = await person();
  const item = await list(dee, { ...light, title: 'Dee’s slider', category: 'grip' });
  const r = await post(eli, `${I}/${item.id}/requests`, { message: 'Hi', wanted_from: day(2), wanted_to: day(3) });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(eli.id, dee.id).run();
  assert.equal((await get(eli, `${I}/${item.id}`)).status, 404);
  assert.ok(!(await get(eli, I)).body.items.some((x) => x.id === item.id));
  assert.equal((await get(dee, `${I}/${item.id}`)).body.requests.length, 0, 'the owner doesn’t see the blocked member’s request');
  assert.equal((await put(dee, `/m/gear-exchange/requests/${r.body.id}`, { action: 'accept' })).status, 409);
});

test('a moderator hides gear with a reason, audited; members can’t hide', async () => {
  await switchTo(true);
  const item = await list(ann, { ...light, title: 'Suspicious lens', category: 'lens' });
  assert.equal((await post(ben, `${I}/${item.id}/hide`, { hidden: true, reason: 'no' })).status, 403);
  assert.equal((await post(mod, `${I}/${item.id}/hide`, { hidden: true })).status, 400);
  assert.equal((await post(mod, `${I}/${item.id}/hide`, { hidden: true, reason: 'Asks for payment off the site' })).body.status, 'hidden');
  const audit = (await w.db.prepare("select actor_id, action from audit_log where target_kind = 'gear_exchange_item' and target_id = ?1").bind(item.id).all()).results;
  assert.deepEqual(audit.map((a) => [a.actor_id, a.action]), [[mod.id, 'gear_exchange_hide']]);
  assert.equal((await get(ben, `${I}/${item.id}`)).status, 404);
  assert.equal((await get(ann, `${I}/${item.id}`)).body.item.hidden_reason, 'Asks for payment off the site');
  assert.equal((await post(boss, `${I}/${item.id}/hide`, { hidden: false })).body.status, 'available');
});

test('shown again after a hide, gear goes back to how it was: lent gear can still be marked returned, given gear stays given', async () => {
  await switchTo(true);
  const loan = await list(ann, { ...light, title: 'Lent then hidden', category: 'grip' });
  const r = await post(ben, `${I}/${loan.id}/requests`, { message: 'Shoot', wanted_from: day(2), wanted_to: day(4) });
  await put(ann, `/m/gear-exchange/requests/${r.body.id}`, { action: 'accept' });
  await post(mod, `${I}/${loan.id}/hide`, { hidden: true, reason: 'Checking a report' });
  assert.equal((await post(mod, `${I}/${loan.id}/hide`, { hidden: false })).body.status, 'lent');
  assert.equal((await get(ann, `${I}/${loan.id}`)).body.item.lent_until, day(4));
  assert.equal((await put(ann, `/m/gear-exchange/requests/${r.body.id}`, { action: 'returned' })).body.item_status, 'available');

  const gift = await list(ann, { ...light, title: 'Given then hidden', offer: 'give' });
  const g = await post(ben, `${I}/${gift.id}/requests`, { message: 'Please' });
  await put(ann, `/m/gear-exchange/requests/${g.body.id}`, { action: 'accept' });
  await post(mod, `${I}/${gift.id}/hide`, { hidden: true, reason: 'Checking' });
  assert.equal((await post(mod, `${I}/${gift.id}/hide`, { hidden: false })).body.status, 'given');
});

test('two accepts at once on the same gear: only one wins', async () => {
  await switchTo(true);
  const item = await list(ann, { ...light, title: 'Race lens', category: 'lens', offer: 'give' });
  const r1 = await post(ben, `${I}/${item.id}/requests`, { message: 'Me' });
  const r2 = await post(cal, `${I}/${item.id}/requests`, { message: 'Me too' });
  const both = await Promise.all([r1, r2].map((r) => put(ann, `/m/gear-exchange/requests/${r.body.id}`, { action: 'accept' })));
  assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
  const reqs = (await get(ann, `${I}/${item.id}`)).body.requests;
  assert.equal(reqs.filter((x) => x.status === 'accepted').length, 1);
});

test('gear of a hibernated member doesn’t show', async () => {
  await switchTo(true);
  const hal = await person();
  const item = await list(hal, { ...light, title: 'Sleepy gear' });
  await w.db.prepare("insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z', '2026-06-01T00:00:00Z')").bind(hal.id).run();
  assert.equal((await get(ben, `${I}/${item.id}`)).status, 404);
});

test('a member can list up to 40 live items', async () => {
  await switchTo(true);
  const fay = await person();
  await w.db.batch(Array.from({ length: 40 }, (_, i) => w.db.prepare("insert into gear_exchange_items (id, owner_id, title, category, offer, condition, area) values (?1, ?2, 'Cable', 'other', 'give', 'good', 'Newark')")
    .bind(`gear-${String(i).padStart(12, 'f')}`, fay.id)));
  const r = await post(fay, I, light);
  assert.deepEqual([r.status, r.body.errors[0].includes('40')], [409, true]);
});

test('View as is look-only', async () => {
  await switchTo(true);
  await w.db.prepare("insert into community_modules (id, enabled) values ('view_as', 1) on conflict (id) do update set enabled = 1").run();
  assert.equal((await w.call(I, { method: 'POST', token: boss.token, body: light, headers: { 'X-View-As': 'community' } })).status, 403);
});
