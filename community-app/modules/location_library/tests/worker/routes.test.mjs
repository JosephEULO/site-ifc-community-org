// Location library (location_library) in the real Worker (Miniflare) with every migration applied: off until switched on,
// sharing, searching and saving places, owner-only changes, area-only (no street addresses), blocks hiding places both
// ways, the team's audited hide, the member limit and View as.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { looksLikeAddress, placeFields } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member', tier = 'community') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, '')")
    .bind(id, `ll${n}@example.test`, `Scout ${n}`, `llscout${n}`, role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle: `llscout${n}` };
}
const P = '/m/location-library/places';
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('location_library', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const diner = { name: 'Corner diner', kind: 'restaurant_bar', area: 'Elizabeth, NJ', description: 'Chrome counters.', features: ['parking', 'night_ok'], access_notes: 'Mondays after 9.' };

let boss; let mod; let ann; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin'); mod = await person('moderator'); ann = await person(); ben = await person();
});
after(() => w?.mf.dispose());

test('tells a street address from an area', () => {
  for (const s of ['123 Main Street', '45b Elm Ave, Newark', '12 rue de la Paix', '8 Calle Mayor']) assert.equal(looksLikeAddress(s), true, s);
  for (const s of ['Elizabeth, NJ', 'Lower East Side', 'District 9, Kampala', 'Studio 54 area']) assert.equal(looksLikeAddress(s), false, s);
});

test('cleans and checks what a member sends', () => {
  const { out } = placeFields({ name: '  Old  mill ', kind: 'warehouse', area: ' Paterson, NJ ', features: ['quiet', 'parking', 'quiet'] }, { partial: false });
  assert.equal(out.name, 'Old mill');
  assert.equal(out.area, 'Paterson, NJ');
  assert.equal(out.features, '["parking","quiet"]');
  assert.match(placeFields({ name: 'ab', kind: 'house', area: 'NJ' }, { partial: false }).error, /at least 3/);
  assert.match(placeFields({ name: 'Diner', kind: 'castle', area: 'NJ' }, { partial: false }).error, /kind/);
  assert.match(placeFields({ features: ['pool'] }, { partial: true }).error, /isn’t on the list/);
  assert.deepEqual(placeFields({ description: 'New words' }, { partial: true }).out, { description: 'New words' });
});

test('with no switch row every route is 404 module_off, the Super Admin too; visitors are asked to sign in once on', async () => {
  for (const who of [ann, boss]) assert.deepEqual([(await get(who, P)).status, (await get(who, P)).body.error], [404, 'module_off']);
  await switchTo(false);
  assert.equal((await get(ann, P)).status, 404);
  assert.equal((await get(boss, P)).status, 200, 'the team gets through once the row exists');
  await switchTo(true);
  assert.equal((await get(null, P)).status, 401);
});

test('a member shares a place; others find it by text, kind and feature, and save it', async () => {
  await switchTo(true);
  const made = await post(ann, P, diner);
  assert.equal(made.status, 201);
  const p = made.body.place;
  assert.match(p.id, /^loc-[a-z0-9]{12}$/);
  assert.deepEqual([p.name, p.area, p.features, p.mine, p.owner.handle], ['Corner diner', 'Elizabeth, NJ', ['parking', 'night_ok'], true, ann.handle]);
  assert.equal('owner_id' in p, false, 'no internal ids');
  await post(ann, P, { name: 'Pier at dawn', kind: 'outdoor', area: 'Bayonne, NJ', features: ['natural_light'] });

  const all = await get(ben, P);
  assert.equal(all.status, 200);
  assert.ok(all.body.places.some((x) => x.id === p.id && x.mine === false && x.saved === false));
  assert.deepEqual((await get(ben, `${P}?q=chrome`)).body.places.map((x) => x.name), ['Corner diner']);
  assert.deepEqual((await get(ben, `${P}?kind=outdoor`)).body.places.map((x) => x.name), ['Pier at dawn']);
  assert.deepEqual((await get(ben, `${P}?feature=night_ok`)).body.places.map((x) => x.name), ['Corner diner']);
  assert.deepEqual((await get(ben, `${P}?q=100%25`)).body.places, [], 'a % in the search is plain text');

  assert.deepEqual((await put(ben, `${P}/${p.id}/save`, { saved: true })).body, { id: p.id, saved: true });
  await put(ben, `${P}/${p.id}/save`, { saved: true });
  const saved = await get(ben, `${P}?view=saved`);
  assert.deepEqual(saved.body.places.map((x) => [x.name, x.saved, x.saves]), [['Corner diner', true, 1]]);
  await put(ben, `${P}/${p.id}/save`, { saved: false });
  assert.deepEqual((await get(ben, `${P}?view=saved`)).body.places, []);
});

test('the area must be a city or neighbourhood, and every field is checked', async () => {
  await switchTo(true);
  const r = await post(ann, P, { ...diner, area: '221 Baker Street' });
  assert.equal(r.status, 400);
  assert.match(r.body.errors[0], /not a street address/);
  assert.equal((await post(ann, P, { ...diner, kind: 'castle' })).status, 400);
  assert.equal((await post(ann, P, { ...diner, name: 'x' })).status, 400);
  assert.equal((await post(ann, P, { ...diner, features: ['pool'] })).status, 400);
  const long = await post(ann, P, { ...diner, name: 'Long words', description: 'a'.repeat(5000) });
  assert.equal(long.body.place.description.length, 1500);
});

test('only the owner changes or archives a place; archived places are theirs alone', async () => {
  await switchTo(true);
  const { place } = (await post(ann, P, { ...diner, name: 'Loft' })).body;
  assert.equal((await put(ben, `${P}/${place.id}`, { name: 'Mine now' })).status, 403);
  assert.equal((await post(ben, `${P}/${place.id}/archive`, { archived: true })).status, 403);
  assert.equal((await put(ann, `${P}/${place.id}`, { name: 'Sunny loft' })).body.place.name, 'Sunny loft');
  assert.deepEqual((await post(ann, `${P}/${place.id}/archive`, { archived: true })).body, { id: place.id, status: 'archived' });
  assert.equal((await get(ben, `${P}/${place.id}`)).status, 404);
  assert.ok(!(await get(ben, P)).body.places.some((x) => x.id === place.id));
  assert.ok((await get(ann, `${P}?view=mine`)).body.places.some((x) => x.id === place.id && x.status === 'archived'));
  assert.equal((await post(ann, `${P}/${place.id}/archive`, { archived: false })).body.status, 'live');
});

test('a block hides each member’s places from the other, in lists and by id', async () => {
  await switchTo(true);
  const cat = await person(); const dan = await person();
  const { place } = (await post(cat, P, { ...diner, name: 'Cat’s garage', kind: 'warehouse' })).body;
  assert.equal((await get(dan, `${P}/${place.id}`)).status, 200);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(cat.id, dan.id).run();
  assert.equal((await get(dan, `${P}/${place.id}`)).status, 404, 'the blocked member can’t see it');
  assert.ok(!(await get(dan, P)).body.places.some((x) => x.id === place.id));
  assert.equal((await put(dan, `${P}/${place.id}/save`, { saved: true })).status, 404);
  const { place: hers } = (await post(dan, P, { ...diner, name: 'Dan’s roof', kind: 'outdoor' })).body;
  assert.equal((await get(cat, `${P}/${hers.id}`)).status, 404, 'and the blocker can’t see theirs either');
});

test('places of deleted members never show', async () => {
  await switchTo(true);
  const eve = await person();
  const { place } = (await post(eve, P, { ...diner, name: 'Eve’s barn', kind: 'other' })).body;
  await w.db.prepare("update profiles set deleted_at = '2026-12-30T00:00:00Z' where id = ?1").bind(eve.id).run();
  assert.equal((await get(ben, `${P}/${place.id}`)).status, 404);
});

test('places of a hibernated member don’t show; an archived place hidden and shown again stays archived', async () => {
  await switchTo(true);
  const hal = await person();
  const { place } = (await post(hal, P, { ...diner, name: 'Hal’s porch', kind: 'house' })).body;
  await w.db.prepare("insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z', '2026-06-01T00:00:00Z')").bind(hal.id).run();
  assert.equal((await get(ben, `${P}/${place.id}`)).status, 404);
  const { place: old } = (await post(ann, P, { ...diner, name: 'Archived barn', kind: 'other' })).body;
  await post(ann, `${P}/${old.id}/archive`, { archived: true });
  await post(mod, `${P}/${old.id}/hide`, { hidden: true, reason: 'Checking a report' });
  assert.equal((await post(mod, `${P}/${old.id}/hide`, { hidden: false })).body.status, 'archived');
});

test('a moderator hides a place with a reason, audited; the owner sees why, others don’t see it; members can’t hide', async () => {
  await switchTo(true);
  const { place } = (await post(ann, P, { ...diner, name: 'Someone’s house', kind: 'house' })).body;
  assert.equal((await post(ben, `${P}/${place.id}/hide`, { hidden: true, reason: 'nope' })).status, 403);
  assert.equal((await post(mod, `${P}/${place.id}/hide`, { hidden: true })).status, 400, 'a reason is needed');
  assert.deepEqual((await post(mod, `${P}/${place.id}/hide`, { hidden: true, reason: 'Shared without the owner’s OK' })).body, { id: place.id, status: 'hidden' });
  const audit = await w.db.prepare("select actor_id, action, target_id, after from audit_log where target_kind = 'location_library_place' and target_id = ?1").bind(place.id).all();
  assert.equal(audit.results.length, 1);
  assert.deepEqual([audit.results[0].actor_id, audit.results[0].action], [mod.id, 'location_library_hide']);
  assert.equal((await get(ben, `${P}/${place.id}`)).status, 404);
  const own = await get(ann, `${P}/${place.id}`);
  assert.deepEqual([own.body.place.status, own.body.place.hidden_reason], ['hidden', 'Shared without the owner’s OK']);
  assert.equal((await post(ann, `${P}/${place.id}/archive`, { archived: false })).status, 409, 'the owner can’t put a hidden place back');
  assert.equal((await post(boss, `${P}/${place.id}/hide`, { hidden: false })).body.status, 'live');
  assert.equal((await get(ben, `${P}/${place.id}`)).body.place.hidden_reason, null);
});

test('a member can share up to 50 live places', async () => {
  await switchTo(true);
  const fay = await person();
  await w.db.batch(Array.from({ length: 50 }, (_, i) => w.db.prepare("insert into location_library_places (id, owner_id, name, kind, area) values (?1, ?2, 'Spot', 'street', 'Newark')")
    .bind(`loc-${String(i).padStart(12, 'f')}`, fay.id)));
  const r = await post(fay, P, diner);
  assert.deepEqual([r.status, r.body.errors[0].includes('50')], [409, true]);
});

test('pages of 24 with a cursor, newest first', async () => {
  await switchTo(true);
  const gus = await person();
  await w.db.batch(Array.from({ length: 30 }, (_, i) => w.db.prepare("insert into location_library_places (id, owner_id, name, kind, area, created_at) values (?1, ?2, ?3, 'studio', 'Gusville', ?4)")
    .bind(`loc-${String(i).padStart(12, 'g')}`, gus.id, `Gus studio ${i}`, new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString())));
  const one = await get(gus, `${P}?view=mine`);
  assert.equal(one.body.places.length, 24);
  assert.equal(one.body.places[0].name, 'Gus studio 29');
  const two = await get(gus, `${P}?view=mine&cursor=${encodeURIComponent(one.body.next)}`);
  assert.deepEqual([two.body.places.length, two.body.next, two.body.places.at(-1).name], [6, null, 'Gus studio 0']);
});

test('View as is look-only', async () => {
  await switchTo(true);
  await w.db.prepare("insert into community_modules (id, enabled) values ('view_as', 1) on conflict (id) do update set enabled = 1").run();
  const r = await w.call(P, { method: 'POST', token: boss.token, body: diner, headers: { 'X-View-As': 'community' } });
  assert.equal(r.status, 403);
});

test('the owner’s level setting (module_access) is enforced', async () => {
  await switchTo(true);
  await w.db.prepare("insert into module_access (module_id, rule) values ('location_library', ?1) on conflict (module_id) do update set rule = excluded.rule")
    .bind(JSON.stringify({ kind: 'min', tier: 'studio', below: 'locked' })).run();
  assert.equal((await get(ben, P)).status, 403);
  await w.db.prepare("delete from module_access where module_id = 'location_library'").run();
  assert.equal((await get(ben, P)).status, 200);
});
