// Chapter hubs (migration 0036; Joey, Dec 13, 2026): a statewide chapter lists the local chapters under it. One level only,
// the Super Admin sets it, every change is logged, and switch chapter_hubs (under chapters) hides the link while off
// without clearing it. Every chapter here is made up for the test: never a real one (and never the archived NYC chapter).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w, admin, ana;
let n = 0;
const DAY = 86400e3;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'hub' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `hub${n}@example.test`, `Hub Person ${n}`, `hubp${n}`, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => on === null
  ? w.db.prepare('delete from community_modules where id = ?1').bind(id).run()
  : w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1').bind(summary).all()).results;
async function chapter(slug, name) {
  const r = await post(admin, '/chapters', { slug, name, area: 'Testland', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const parentOf = async (who, id) => (await get(who, '/chapters')).body.find((c) => c.id === id)?.parent_id;
const setParent = (who, id, parentId) => post(who, `/chapters/${id}/parent`, { parentId });

let HUB, LOCAL_A, LOCAL_B, OTHER;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  ana = await person();
  await setModule('chapters', true);
  HUB = await chapter('teststatehub', 'Teststate Hub');
  LOCAL_A = await chapter('testlocala', 'Testlocal A');
  LOCAL_B = await chapter('testlocalb', 'Testlocal B');
  OTHER = await chapter('testother', 'Testother');
});
after(() => w?.mf.dispose());

test('the Super Admin puts a chapter under a hub; members see the link; it is logged', async () => {
  assert.equal(await parentOf(ana, LOCAL_A), null, 'no hub to start');
  assert.equal((await setParent(ana, LOCAL_A, HUB)).status, 403, 'members can’t');
  assert.equal((await setParent(admin, LOCAL_A, HUB)).body, true);
  assert.equal((await setParent(admin, LOCAL_B, HUB)).body, true);
  assert.equal(await parentOf(ana, LOCAL_A), HUB);
  const children = (await get(ana, '/chapters')).body.filter((c) => c.parent_id === HUB).map((c) => c.id).sort();
  assert.deepEqual(children, [LOCAL_A, LOCAL_B].sort(), 'the hub’s local chapters, from the list');
  assert.equal((await get(ana, '/chapters/slug/testlocala')).body.parent_id, HUB, 'one chapter’s page has it too');
  assert.equal((await audits('Put the Testlocal A chapter under Teststate Hub')).length, 1);
  assert.equal((await setParent(admin, LOCAL_A, HUB)).body, true, 'again changes nothing');
  assert.equal((await audits('Put the Testlocal A chapter under Teststate Hub')).length, 1);
});

test('one level only: no hub under a local chapter, no hub under another, not itself, only real chapters', async () => {
  const words = (r) => [r.status, r.body.errors?.[0]];
  assert.deepEqual(words(await setParent(admin, OTHER, LOCAL_A)),
    [400, 'Testlocal A is already part of another chapter. Hubs are one level: pick a chapter that isn’t under one.']);
  assert.deepEqual(words(await setParent(admin, HUB, OTHER)), [400, 'Teststate Hub has local chapters under it, so it can’t go under another chapter.']);
  assert.deepEqual(words(await setParent(admin, OTHER, OTHER)), [400, 'A chapter can’t be part of itself.']);
  assert.deepEqual(words(await setParent(admin, OTHER, crypto.randomUUID())), [400, 'Pick a chapter from the list.']);
  assert.deepEqual(words(await setParent(admin, OTHER, 'not-an-id')), [400, 'Pick a chapter from the list.']);
  // No cycle: the hub has no parent, and nothing was written by the refusals.
  assert.equal(await parentOf(admin, HUB), null);
  assert.equal(await parentOf(admin, OTHER), null);
});

test('an archived chapter can’t become a hub', async () => {
  const gone = await chapter('testarchived', 'Testarchived');
  await post(admin, `/chapters/${gone}/archive`);
  assert.equal((await setParent(admin, OTHER, gone)).status, 400);
  assert.equal(await parentOf(admin, OTHER), null);
});

test('clearing the hub takes the chapter out, logged', async () => {
  assert.equal((await setParent(admin, LOCAL_B, null)).body, true);
  assert.equal(await parentOf(ana, LOCAL_B), null);
  assert.equal((await audits('Took the Testlocal B chapter out of Teststate Hub')).length, 1);
  assert.equal((await setParent(admin, LOCAL_B, null)).body, true, 'already out: nothing to do');
  assert.equal((await audits('Took the Testlocal B chapter out of Teststate Hub')).length, 1);
  assert.equal((await setParent(admin, LOCAL_B, HUB)).body, true, 'and back under it');
});

test('switch chapter_hubs: on with no row; off hides the link from members and keeps it; on shows it again', async () => {
  await setModule('chapter_hubs', null);
  assert.equal(await parentOf(ana, LOCAL_A), HUB, 'a missing row reads as on');
  await setModule('chapter_hubs', false);
  assert.equal(await parentOf(ana, LOCAL_A), null, 'hidden from members');
  assert.equal((await get(ana, '/chapters/slug/testlocala')).body.parent_id, null);
  assert.equal(await parentOf(admin, LOCAL_A), HUB, 'the Super Admin still sees it, to manage it');
  assert.equal((await w.db.prepare('select parent_id from chapters where id = ?1').bind(LOCAL_A).first()).parent_id, HUB, 'kept');
  await setModule('chapter_hubs', true);
  assert.equal(await parentOf(ana, LOCAL_A), HUB);
  // It folds under chapters: with chapters off, members see no chapters at all, and the switch reads off.
  await setModule('chapters', false);
  assert.deepEqual((await get(ana, '/chapters')).body, []);
  await setModule('chapters', true);
  await setModule('chapter_hubs', null);
});

test('membership is unchanged: a member joins the hub and a local chapter', async () => {
  await w.db.batch([HUB, LOCAL_A].map((id) => w.db.prepare("insert into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)")
    .bind(id, ana.id, new Date().toISOString(), admin.id)));
  assert.equal((await post(ana, `/chapters/${HUB}/join`)).body, true);
  assert.equal((await post(ana, `/chapters/${LOCAL_A}/join`)).body, true);
  const list = (await get(ana, '/chapters')).body;
  assert.deepEqual([HUB, LOCAL_A].map((id) => list.find((c) => c.id === id).joined), [true, true]);
});

test('a country hub with city chapters under it, the same one-level rule (made-up country and cities)', async () => {
  const country = await chapter('testlandia', 'Testlandia');
  const cityA = await chapter('testcitya', 'Testcity A');
  const cityB = await chapter('testcityb', 'Testcity B');
  await post(admin, `/chapters/${country}/areas`, { countryCode: 'ZZ', region: '', city: '' });
  await post(admin, `/chapters/${cityA}/areas`, { countryCode: 'ZZ', region: 'Testshire', city: 'Testcity A' });
  for (const c of [cityA, cityB]) assert.equal((await setParent(admin, c, country)).body, true);
  const list = (await get(ana, '/chapters')).body;
  assert.deepEqual(list.filter((c) => c.parent_id === country).map((c) => c.name).sort(), ['Testcity A', 'Testcity B']);
  // A city can't take chapters under it while it's under the country, and the country can't go under a state hub.
  assert.equal((await setParent(admin, OTHER, cityA)).status, 400);
  assert.equal((await setParent(admin, country, HUB)).status, 400);
  // Areas overlap (the country covers the city): both keep their own areas.
  const areas = (id) => list.find((c) => c.id === id).areas.map((a) => [a.country_code, a.region, a.city]);
  assert.deepEqual(areas(country), [['ZZ', '', '']]);
  assert.deepEqual(areas(cityA), [['ZZ', 'Testshire', 'Testcity A']]);
});
