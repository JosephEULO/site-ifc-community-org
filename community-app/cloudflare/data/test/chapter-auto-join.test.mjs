// Chapter auto-join (switch chapter_auto_join, off to start; migration 0036; owner, Dec 13, 2026). A member who sets their
// own place, or finishes sign-up with one, is placed in the most local live chapter: city, then region, then country.
// Open: joined (and its Room), with one notice; closed: a suggestion shown once it opens. Never archived chapters, never
// members hiding their location, never twice (leaving is respected). One-click switch and leave; a read-only dry run.
// Made-up places only (the region "Testlandia" with its made-up towns); never a real chapter, never NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { areaFit, bestChapterFor } from '../src/modules/chapters.js';

let w, admin;
let n = 0;
const DAY = 86400e3;
async function person({ role = 'member', showLocation = 1 } = {}) {
  const id = crypto.randomUUID();
  const token = 'aj' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `aj${n}@example.test`, `Auto Person ${n}`, `ajp${n}`, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id, show_location) values (?1, ?2)').bind(id, showLocation),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token, name: `Auto Person ${n}` };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const setPlace = (who, region, city) => post(who, `/places/${who.id}`, { country: 'US', region, city });
const memberOf = async (who) => (await w.db.prepare('select c.slug from chapter_members m join chapters c on c.id = m.chapter_id where m.profile_id = ?1 order by c.slug').bind(who.id).all()).results.map((r) => r.slug);
async function chapter(slug, name, areas, { open = true } = {}) {
  const r = await post(admin, '/chapters', { slug, name, area: name, description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: open, guestPreview: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const [region, city] of areas) assert.equal((await post(admin, `/chapters/${r.body}/areas`, { countryCode: 'US', region, city })).status, 200);
  return r.body;
}

const C = {};
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ role: 'super_admin' });
  await setModule('chapters', true);
  C.region = await chapter('testlandia', 'Testlandia', [['Testlandia', '']]);
  C.city = await chapter('testcity', 'Testcity', [['Testlandia', 'Testcity']]);
  C.closed = await chapter('testclosed', 'Testclosed', [['Testlandia', 'Testclosedtown']], { open: false });
  C.archived = await chapter('testarchived', 'Testarchived', [['Testlandia', 'Testoldtown']]);
  await post(admin, `/chapters/${C.archived}/archive`);
});
after(() => w?.mf.dispose());

test('the matcher: city beats region beats country; archived chapters never count', () => {
  const place = { country_code: 'US', region: 'Testlandia', city: 'Testcity' };
  assert.deepEqual([areaFit(place, { country_code: 'US', region: '', city: '' }), areaFit(place, { country_code: 'US', region: 'testlandia', city: '' }),
    areaFit(place, { country_code: 'US', region: 'Testlandia', city: 'Testcity' }), areaFit(place, { country_code: 'FR', region: '', city: '' })], [1, 2, 3, 0]);
  const list = [
    { id: 'country', areas: [{ country_code: 'US', region: '', city: '' }] },
    { id: 'city-archived', archived_at: 'x', areas: [{ country_code: 'US', region: 'Testlandia', city: 'Testcity' }] },
    { id: 'region', areas: [{ country_code: 'US', region: 'Testlandia', city: '' }] },
  ];
  assert.equal(bestChapterFor(place, list).chapter.id, 'region');
  assert.equal(bestChapterFor({ country_code: 'US', region: 'Elsewhere', city: 'X' }, list).chapter.id, 'country');
  assert.equal(bestChapterFor({ country_code: 'GB', region: '', city: 'X' }, list), null);
});

test('off to start: setting a place places nobody', async () => {
  const ana = await person();
  assert.equal((await setPlace(ana, 'Testlandia', 'Testcity')).status, 200);
  assert.deepEqual(await memberOf(ana), []);
  assert.equal((await one('select count(*) as n from chapter_placements where profile_id = ?1', ana.id)).n, 0);
  assert.deepEqual((await get(ana, '/chapters/placement')).body, { joined: null, switch_to: [], suggested: null });
});

test('on: the city chapter first; joined with its Room, one notice, logged', async () => {
  await setModule('chapter_auto_join', true);
  const ben = await person();
  await setPlace(ben, 'Testlandia', 'Testcity');
  assert.deepEqual(await memberOf(ben), ['testcity']);
  const space = (await one('select space_id from chapters where id = ?1', C.city)).space_id;
  assert.ok(await one('select 1 from space_members where space_id = ?1 and profile_id = ?2', space, ben.id), 'in the chapter’s Room');
  const notes = (await w.db.prepare("select kind, detail, link from notifications where profile_id = ?1 and kind = 'chapter_joined'").bind(ben.id).all()).results;
  assert.deepEqual(notes, [{ kind: 'chapter_joined', detail: 'Testcity', link: '/chapters' }]);
  assert.ok(await one('select 1 from audit_log where summary = ?1', `Placed ${ben.name} in the Testcity chapter (auto-join)`));
  await setPlace(ben, 'Testlandia', 'Testcity');
  assert.equal((await one("select count(*) as n from notifications where profile_id = ?1 and kind = 'chapter_joined'", ben.id)).n, 1, 'never twice');
});

test('then the region’s chapter; an archived chapter is skipped', async () => {
  const cy = await person();
  await setPlace(cy, 'Testlandia', 'Othertown');
  assert.deepEqual(await memberOf(cy), ['testlandia']);
  const dee = await person();
  await setPlace(dee, 'Testlandia', 'Testoldtown');
  assert.deepEqual(await memberOf(dee), ['testlandia'], 'the archived city chapter takes nobody');
});

test('then the country’s chapter', async () => {
  const country = await chapter('testcountry', 'Testcountry', [['', '']]);
  const eve = await person();
  await setPlace(eve, 'Nowhereland', 'Smalltown');
  assert.deepEqual(await memberOf(eve), ['testcountry']);
  await post(admin, `/chapters/${country}/archive`);
});

test('a member hiding their location is never placed', async () => {
  const hid = await person({ showLocation: 0 });
  await setPlace(hid, 'Testlandia', 'Testcity');
  assert.deepEqual(await memberOf(hid), []);
  assert.equal((await one('select count(*) as n from chapter_placements where profile_id = ?1', hid.id)).n, 0);
});

test('a closed best chapter is a suggestion, shown once it opens, then joined in one click', async () => {
  const fay = await person();
  await setPlace(fay, 'Testlandia', 'Testclosedtown');
  assert.deepEqual(await memberOf(fay), [], 'not joined: it’s closed');
  assert.equal((await one('select kind from chapter_placements where profile_id = ?1', fay.id)).kind, 'suggested');
  assert.equal((await get(fay, '/chapters/placement')).body.suggested, null, 'a closed chapter isn’t shown');
  const c = (await get(admin, '/chapters')).body.find((x) => x.id === C.closed);
  await post(admin, `/chapters/${C.closed}/edit`, { slug: c.slug, name: c.name, area: c.area, description: c.description, spaceId: c.space_id, timeZone: c.time_zone, language: c.language, isOpen: true, guestPreview: false });
  assert.equal((await get(fay, '/chapters/placement')).body.suggested.name, 'Testclosed');
  assert.equal((await post(fay, `/chapters/${C.closed}/join`)).body, true);
  assert.equal((await get(fay, '/chapters/placement')).body.suggested, null, 'joined: no longer suggested');
});

test('leaving is respected: setting the place again doesn’t put them back', async () => {
  const gus = await person();
  await setPlace(gus, 'Testlandia', 'Testcity');
  assert.equal((await post(gus, `/chapters/${C.city}/leave`)).body, true);
  await setPlace(gus, 'Testlandia', 'Testcity');
  assert.deepEqual(await memberOf(gus), []);
});

test('the notice: switch in one click, leave in one click, close it', async () => {
  const hal = await person();
  await setPlace(hal, 'Testlandia', 'Testcity');
  const p = (await get(hal, '/chapters/placement')).body;
  assert.equal(p.joined.name, 'Testcity');
  assert.deepEqual(p.switch_to.map((c) => c.name), ['Testlandia'], 'other open chapters covering their place');
  assert.equal((await post(hal, `/chapters/${C.city}/switch`, { to: C.region })).body, true);
  assert.deepEqual(await memberOf(hal), ['testlandia']);
  assert.equal((await post(hal, `/chapters/${C.city}/switch`, { to: crypto.randomUUID() })).status, 400);
  const ivy = await person();
  await setPlace(ivy, 'Testlandia', 'Testcity');
  assert.equal((await post(ivy, `/chapters/${C.city}/placement/dismiss`)).body, true);
  assert.equal((await get(ivy, '/chapters/placement')).body.joined, null, 'closed');
  assert.deepEqual(await memberOf(ivy), ['testcity'], 'closing the notice doesn’t leave');
});

test('finishing sign-up places a member who already gave their place', async () => {
  const jo = await person();
  await w.db.prepare("insert into member_places (profile_id, country_code, region, city) values (?1, 'US', 'Testlandia', 'Testcity')").bind(jo.id).run();
  for (const step of ['photo', 'cover', 'basics', 'roles', 'bio']) assert.equal((await post(jo, '/onboarding/step', { step, skip: true })).status, 200);
  assert.deepEqual(await memberOf(jo), ['testcity']);
});

test('the dry run: counts only, the Super Admin only, writes nothing', async () => {
  const before = (await one('select count(*) as n from chapter_members')).n;
  const placedBefore = (await one('select count(*) as n from chapter_placements')).n;
  // Existing members (places saved before the switch, straight into the table) to count.
  for (const [region, city] of [['Testlandia', 'Testcity'], ['Testlandia', 'Testcity'], ['Testlandia', 'Elsewhere']]) {
    const p = await person();
    await w.db.prepare("insert into member_places (profile_id, country_code, region, city) values (?1, 'US', ?2, ?3)").bind(p.id, region, city).run();
  }
  const hidden = await person({ showLocation: 0 });
  await w.db.prepare("insert into member_places (profile_id, country_code, region, city) values (?1, 'US', 'Testlandia', 'Testcity')").bind(hidden.id).run();
  const someone = await person();
  assert.equal((await get(someone, '/chapters/auto-join/dry-run')).status, 403);
  const r = (await get(admin, '/chapters/auto-join/dry-run')).body;
  const by = Object.fromEntries(r.chapters.map((c) => [c.slug, c]));
  // The two above, plus the member from the first test who gave their place while the switch was off.
  assert.equal(by.testcity.would_join, 3);
  assert.ok(by.testlandia.would_join >= 1);
  assert.ok(r.hidden_location >= 2);
  assert.ok(!JSON.stringify(r).includes('Auto Person'), 'no names');
  assert.equal((await one('select count(*) as n from chapter_members')).n, before);
  assert.equal((await one('select count(*) as n from chapter_placements')).n, placedBefore);
});
