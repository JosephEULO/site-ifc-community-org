// Chapter hubs (migration 0036; owner, Dec 13, 2026): chapters nest as a tree up to 4 levels (country, state, city,
// neighbourhood), with no cycles; moving a chapter moves everything under it. The Super Admin sets it, every change is
// logged, a chapter with live chapters under it isn't archived, and switch chapter_hubs (under chapters) hides the links
// while off without clearing them. Every chapter here is made up: never a real one (and never the archived NYC chapter).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { MAX_CHAPTER_DEPTH, depthOf, heightOf, parentRefusal, subtreeIds } from '../src/modules/chapters.js';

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

let LAND, CITY, QUARTER, OTHER, SOLO;
const words = (r) => [r.status, r.body.errors?.[0]];
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  ana = await person();
  await setModule('chapters', true);
  LAND = await chapter('testlandia', 'Testlandia');
  CITY = await chapter('testcity', 'Testcity');
  QUARTER = await chapter('testquarter', 'Testquarter');
  OTHER = await chapter('testother', 'Testother');
  SOLO = await chapter('testsolo', 'Testsolo');
});
after(() => w?.mf.dispose());

test('the tree rules as plain helpers', () => {
  const rows = [{ id: 'a' }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: 'b' }, { id: 'd' }, { id: 'e', parent_id: 'd' }];
  assert.deepEqual([...subtreeIds(rows, 'a')], ['a', 'b', 'c']);
  assert.deepEqual([depthOf(rows, 'a'), depthOf(rows, 'c'), heightOf(rows, 'a'), heightOf(rows, 'c')], [1, 3, 3, 1]);
  assert.equal(MAX_CHAPTER_DEPTH, 4);
  assert.match(parentRefusal(rows, 'a', 'c'), /under itself/);
  assert.equal(parentRefusal(rows, 'e', 'c'), null, '3 + 1 = 4 levels is fine');
  assert.match(parentRefusal(rows, 'd', 'c'), /more than 4 levels/, 'd brings e: 3 + 2 = 5');
});

test('a 3-level chain: Testlandia > Testcity > Testquarter; members see the links; logged; members can’t set them', async () => {
  assert.equal(await parentOf(ana, CITY), null, 'no hub to start');
  assert.equal((await setParent(ana, CITY, LAND)).status, 403);
  assert.equal((await setParent(admin, CITY, LAND)).body, true);
  assert.equal((await setParent(admin, QUARTER, CITY)).body, true);
  assert.deepEqual([await parentOf(ana, CITY), await parentOf(ana, QUARTER)], [LAND, CITY]);
  assert.equal((await get(ana, '/chapters/slug/testquarter')).body.parent_id, CITY, 'one chapter’s page has it too');
  assert.equal((await audits('Put the Testcity chapter under Testlandia')).length, 1);
  assert.equal((await setParent(admin, CITY, LAND)).body, true, 'again changes nothing');
  assert.equal((await audits('Put the Testcity chapter under Testlandia')).length, 1);
});

test('cycles are refused: not under itself, not under a chapter that is part of it', async () => {
  const cycle = [400, 'A chapter can’t go under itself or under a chapter that is part of it.'];
  assert.deepEqual(words(await setParent(admin, LAND, LAND)), cycle);
  assert.deepEqual(words(await setParent(admin, LAND, CITY)), cycle);
  assert.deepEqual(words(await setParent(admin, LAND, QUARTER)), cycle, 'a grandchild too');
  assert.deepEqual(words(await setParent(admin, OTHER, crypto.randomUUID())), [400, 'Pick a chapter from the list.']);
  assert.deepEqual(words(await setParent(admin, OTHER, 'not-an-id')), [400, 'Pick a chapter from the list.']);
  assert.equal(await parentOf(admin, LAND), null, 'nothing was written');
});

test('the depth cap: 4 levels, counting everything that moves', async () => {
  assert.equal((await setParent(admin, SOLO, QUARTER)).body, true, 'level 4 is allowed');
  const deeper = await chapter('testdeeper', 'Testdeeper');
  assert.deepEqual(words(await setParent(admin, deeper, SOLO)),
    [400, 'That would make the chapters more than 4 levels deep. Pick a chapter higher up, or move some of Testdeeper’s chapters first.']);
  // Testother with Testdeeper under it spans 2 levels: under Testcity (level 2) makes 4, under Testquarter (level 3) makes 5.
  assert.equal((await setParent(admin, deeper, OTHER)).body, true);
  assert.equal((await setParent(admin, OTHER, CITY)).body, true, '2 + 2 = 4');
  assert.equal((await setParent(admin, OTHER, null)).body, true);
  assert.equal((await setParent(admin, OTHER, QUARTER)).status, 400, '3 + 2 = 5');
  assert.equal(await parentOf(admin, OTHER), null);
  await setParent(admin, deeper, null);
  await setParent(admin, SOLO, null);
});

test('moving a chapter moves its whole subtree', async () => {
  // Testcity (with Testquarter under it) moves from Testlandia to Testother; Testquarter stays under Testcity.
  assert.equal((await setParent(admin, CITY, OTHER)).body, true);
  assert.deepEqual([await parentOf(ana, CITY), await parentOf(ana, QUARTER)], [OTHER, CITY]);
  assert.equal((await audits('Put the Testcity chapter under Testother')).length, 1);
  assert.equal((await setParent(admin, CITY, LAND)).body, true, 'and back');
});

test('clearing the parent takes the chapter (and its chapters) out, logged', async () => {
  assert.equal((await setParent(admin, CITY, null)).body, true);
  assert.deepEqual([await parentOf(ana, CITY), await parentOf(ana, QUARTER)], [null, CITY]);
  assert.equal((await audits('Took the Testcity chapter out of Testlandia')).length, 1);
  assert.equal((await setParent(admin, CITY, null)).body, true, 'already out: nothing to do');
  assert.equal((await audits('Took the Testcity chapter out of Testlandia')).length, 1);
  assert.equal((await setParent(admin, CITY, LAND)).body, true);
});

test('archiving: refused while live chapters are under it; an archived chapter can’t be picked as a parent', async () => {
  assert.deepEqual(words(await post(admin, `/chapters/${CITY}/archive`)), [400, 'Testcity has local chapters under it. Move or archive them first.']);
  assert.equal((await post(admin, `/chapters/${CITY}/remove`)).status, 400, 'the older route too');
  assert.equal((await get(admin, '/chapters')).body.find((c) => c.id === CITY).archived_at, null);
  // Archive the child first, then the parent goes.
  assert.equal((await post(admin, `/chapters/${QUARTER}/archive`)).body, true);
  assert.equal((await post(admin, `/chapters/${CITY}/archive`)).body, true);
  assert.equal((await setParent(admin, SOLO, CITY)).status, 400, 'archived: not a parent');
  await post(admin, `/chapters/${CITY}/restore`);
  await post(admin, `/chapters/${QUARTER}/restore`);
  assert.deepEqual([await parentOf(ana, CITY), await parentOf(ana, QUARTER)], [LAND, CITY], 'restored with the tree as it was');
});

test('switch chapter_hubs: on with no row; off hides the links from members and keeps them; on shows them again', async () => {
  await setModule('chapter_hubs', null);
  assert.equal(await parentOf(ana, CITY), LAND, 'a missing row reads as on');
  await setModule('chapter_hubs', false);
  assert.deepEqual([await parentOf(ana, CITY), await parentOf(ana, QUARTER)], [null, null], 'hidden from members');
  assert.equal((await get(ana, '/chapters/slug/testquarter')).body.parent_id, null);
  assert.equal(await parentOf(admin, QUARTER), CITY, 'the Super Admin still sees it, to manage it');
  assert.equal((await w.db.prepare('select parent_id from chapters where id = ?1').bind(QUARTER).first()).parent_id, CITY, 'kept');
  await setModule('chapter_hubs', true);
  assert.equal(await parentOf(ana, QUARTER), CITY);
  // It folds under chapters: with chapters off, members see no chapters at all.
  await setModule('chapters', false);
  assert.deepEqual((await get(ana, '/chapters')).body, []);
  await setModule('chapters', true);
  await setModule('chapter_hubs', null);
});

test('membership is unchanged: a member joins the country, the city and the quarter', async () => {
  await w.db.batch([LAND, CITY, QUARTER].map((id) => w.db.prepare('insert into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)')
    .bind(id, ana.id, new Date().toISOString(), admin.id)));
  for (const id of [LAND, CITY, QUARTER]) assert.equal((await post(ana, `/chapters/${id}/join`)).body, true);
  const list = (await get(ana, '/chapters')).body;
  assert.deepEqual([LAND, CITY, QUARTER].map((id) => list.find((c) => c.id === id).joined), [true, true, true]);
});
