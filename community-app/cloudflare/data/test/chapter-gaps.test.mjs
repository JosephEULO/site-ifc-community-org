// "No chapter yet" hints (switch chapter_gap_hints; owner, Dec 13, 2026): per city, how many members' places no live
// chapter covers, top 10, counts only. The Super Admin and coordinators only, never public; members who hide their
// location aren't counted. Starts off. Made-up places only: country ZZ (Testlandia), never a real chapter or NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w, admin, coord, ana;
let n = 0;
const DAY = 86400e3;
async function person({ role = 'member', place = null, showLocation = 1, deleted = false } = {}) {
  const id = crypto.randomUUID();
  const token = 'gap' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location, deleted_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(id, `gap${n}@example.test`, `Gap Person ${n}`, `gapp${n}`, role, 'community', '', deleted ? new Date().toISOString() : null),
    w.db.prepare('insert into account_settings (profile_id, show_location) values (?1, ?2)').bind(id, showLocation),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
    ...(place ? [w.db.prepare('insert into member_places (profile_id, country_code, region, city) values (?1, ?2, ?3, ?4)').bind(id, ...place)] : []),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const gaps = (who) => w.call('/chapters/gaps', { token: who?.token });
const setModule = (id, on) => on === null
  ? w.db.prepare('delete from community_modules where id = ?1').bind(id).run()
  : w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
async function chapter(slug, name, areas) {
  const r = await post(admin, '/chapters', { slug, name, area: 'Testlandia', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const [countryCode, region, city] of areas) assert.equal((await post(admin, `/chapters/${r.body}/areas`, { countryCode, region, city })).status, 200);
  return r.body;
}

let CITY;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ role: 'super_admin' });
  coord = await person();
  ana = await person({ place: ['ZZ', 'Teststate', 'Othertown'] });
  await setModule('chapters', true);
  CITY = await chapter('testcity', 'Testcity', [['ZZ', 'Teststate', 'Testcity']]);
  await post(admin, `/chapters/${CITY}/coordinators`, { profileId: coord.id });
  // Two more in Othertown (no chapter), two in Testcity (covered), one hiding their place, one deleted.
  for (let i = 0; i < 2; i++) await person({ place: ['ZZ', 'Teststate', 'Othertown'] });
  for (let i = 0; i < 2; i++) await person({ place: ['ZZ', 'Teststate', 'Testcity'] });
  await person({ place: ['ZZ', 'Teststate', 'Othertown'], showLocation: 0 });
  await person({ place: ['ZZ', 'Teststate', 'Othertown'], deleted: true });
  await person({ place: ['ZZ', 'Otherstate', 'Farville'] });
});
after(() => w?.mf.dispose());

test('starts off: refused for everyone, the Super Admin too', async () => {
  for (const who of [admin, coord, ana]) assert.deepEqual([(await gaps(who)).status, (await gaps(who)).body.error], [404, 'module_off']);
});

test('on: the Super Admin and coordinators only; members and visitors are refused', async () => {
  await setModule('chapter_gap_hints', true);
  assert.equal((await gaps(admin)).status, 200);
  assert.equal((await gaps(coord)).status, 200);
  assert.equal((await gaps(ana)).status, 403);
  assert.equal((await gaps(null)).status, 401);
});

test('counts places no chapter covers, without names; hidden and deleted members aren’t counted', async () => {
  const r = await gaps(admin);
  assert.deepEqual(r.body, [
    { country_code: 'ZZ', region: 'Teststate', city: 'Othertown', members: 3 },
    { country_code: 'ZZ', region: 'Otherstate', city: 'Farville', members: 1 },
  ]);
  assert.ok(!JSON.stringify(r.body).includes('Gap Person'), 'no names');
});

test('a statewide chapter covers its cities; an archived one doesn’t', async () => {
  const state = await chapter('teststate', 'Teststate', [['ZZ', 'Teststate', '']]);
  assert.deepEqual((await gaps(admin)).body.map((g) => g.city), ['Farville']);
  await post(admin, `/chapters/${state}/archive`);
  assert.deepEqual((await gaps(admin)).body.map((g) => g.city), ['Othertown', 'Farville']);
});

test('the top 10 only, most members first', async () => {
  for (let i = 0; i < 12; i++) await person({ place: ['ZZ', 'Manystate', `Town ${String(i).padStart(2, '0')}`] });
  const r = (await gaps(admin)).body;
  assert.equal(r.length, 10);
  assert.equal(r[0].city, 'Othertown');
});

test('folds under chapters: with chapters off, refused', async () => {
  await setModule('chapters', false);
  assert.equal((await gaps(admin)).status, 404);
  await setModule('chapters', true);
  await setModule('chapter_gap_hints', null);
  assert.equal((await gaps(admin)).status, 404, 'a missing row reads as off');
});
