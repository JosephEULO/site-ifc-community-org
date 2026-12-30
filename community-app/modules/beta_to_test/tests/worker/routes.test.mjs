// Pilot HQ › To test (beta_to_test) in the real Worker (Miniflare) with every migration applied: off until switched on
// (with its parent Pilot HQ and Pilot Builder points), the phase 1 starting list, answers per device, points through the
// ledger (2, +2 for an untested item, the multiplier, 20 a day, +10 for a whole phase), Skip taking points back, and the
// Super Admin's audited item changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { cleanLink, phaseToShow } from '../../worker/routes.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
    .bind(id, `tt${n}@example.test`, `Tester ${n}`, `tttester${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const setPhases = (list) => w.db.batch(list.map(([id, from, to]) => w.db.prepare('update beta_phases set starts_on = ?2, ends_on = ?3 where id = ?1').bind(id, from, to)));
const live = async (who, reason) => (await w.db.prepare('select * from builder_points where profile_id = ?1 and reason = ?2 and reversed_at is null').bind(who.id, reason).all()).results;
const sum = async (who) => (await w.db.prepare("select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null and source_kind in ('to_test', 'phase')").bind(who.id).first()).n;
const answer = (who, id, device, a, note) => put(who, `/m/beta-to-test/items/${id}/answer`, { device, answer: a, ...(note === undefined ? {} : { note }) });

let boss; let ann; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin');
  ann = await person();
  ben = await person();
  // No phase today unless a test sets one, so no multiplier. All four start in 2099 for the first tests (before the pilot).
  await setPhases([['release_candidate', '2099-04-05', '2099-04-18'], ['tablet', '2099-03-15', '2099-04-04'], ['mobile', '2099-02-01', '2099-03-14'], ['desktop', '2099-01-01', '2099-01-31']]);
});
after(() => w?.mf.dispose());

test('the rules on their own: the phase shown and links inside the site only', () => {
  const phases = [
    { id: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
    { id: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
  ];
  assert.equal(phaseToShow(phases, '2026-12-29').id, 'desktop', 'before the pilot starts: the first phase');
  assert.equal(phaseToShow(phases, '2027-02-10').id, 'mobile');
  assert.equal(phaseToShow(phases, '2027-06-01').id, 'mobile', 'after the end: the last phase');
  assert.equal(cleanLink('/settings'), '/settings');
  assert.equal(cleanLink(''), null);
  for (const bad of ['//evil.example', 'https://evil.example', 'javascript:alert(1)', '/\\evil', 'settings', '/a b']) assert.equal(cleanLink(bad), undefined, bad);
});

test('off until it, Pilot HQ and Pilot Builder points are all on', async () => {
  assert.equal((await get(ann, '/m/beta-to-test/items')).status, 404, 'no switch row: off for everyone');
  await switchTo('beta_to_test', true);
  assert.equal((await get(ann, '/m/beta-to-test/items')).status, 404, 'its parent Pilot HQ is off');
  await switchTo('beta_hq', true);
  assert.equal((await get(ann, '/m/beta-to-test/items')).status, 404, 'Pilot Builder points are off');
  await switchTo('beta_builder_scorecard', true);
  assert.equal((await get(ann, '/m/beta-to-test/items')).status, 200);
  assert.equal((await get(null, '/m/beta-to-test/items')).status, 401, 'guests are asked to sign in');
});

test('the starting list for phase 1 (Desktop) is there, and the page opens on the next phase before the pilot starts', async () => {
  const r = (await get(ann, '/m/beta-to-test/items')).body;
  assert.equal(r.phase.id, 'desktop');
  assert.equal(r.phase.now, false);
  assert.equal(r.total, 13);
  assert.equal(r.items[0].id, 'desktop-sign-in');
  assert.deepEqual(r.items[0].mine, {});
  assert.deepEqual(r.items[0].untested_on, ['desktop', 'tablet', 'mobile']);
  assert.equal(r.can_edit, false);
  assert.equal(r.points_on, false);
  assert.equal((await get(ann, '/m/beta-to-test/items?phase=mobile')).body.total, 0);
});

test('answers: per device, a note only with Found a problem, and bad answers refused', async () => {
  // From here on Desktop has ended (it still takes answers, with no multiplier); the other phases haven't started.
  await setPhases([['desktop', '2020-01-01', '2020-01-31']]);
  assert.equal((await answer(ann, 'desktop-post', 'watch', 'works')).status, 400);
  assert.equal((await answer(ann, 'desktop-post', 'desktop', 'maybe')).status, 400);
  assert.equal((await answer(ann, 'nope-nope', 'desktop', 'works')).status, 404);
  assert.equal((await answer(ann, 'desktop-post', 'desktop', 'works', 'ignored')).body.note, '');
  const p = await answer(ann, 'desktop-post', 'mobile', 'problem', '  The photo   didn’t upload.  ');
  assert.equal(p.status, 200);
  assert.equal(p.body.note, 'The photo didn’t upload.');
  assert.equal(p.body.points, 0, 'no points while Pilot points are off');
  const item = (await get(ann, '/m/beta-to-test/items?phase=desktop')).body.items.find((i) => i.id === 'desktop-post');
  assert.equal(item.mine.desktop.answer, 'works');
  assert.equal(item.mine.mobile.answer, 'problem');
  assert.equal(item.testers, 2);
  assert.deepEqual(item.untested_on, ['tablet']);
  // Another member doesn't see Ann's answers or notes.
  assert.deepEqual((await get(ben, '/m/beta-to-test/items?phase=desktop')).body.items.find((i) => i.id === 'desktop-post').mine, {});
});

test('a phase that hasn’t started takes no answers yet (and earns nothing early); it opens on its first day', async () => {
  await setPhases([['desktop', day(1), day(30)]]);
  const early = await answer(ben, 'desktop-members', 'desktop', 'works');
  assert.equal(early.status, 409);
  assert.equal(early.body.error, 'phase_not_started');
  assert.equal(early.body.starts_on, day(1));
  assert.equal((await w.db.prepare("select count(*) as n from beta_to_test_results where item_id = 'desktop-members'").first()).n, 0, 'nothing saved');
  await setPhases([['desktop', day(0), day(30)]]);
  assert.equal((await answer(ben, 'desktop-members', 'desktop', 'skip')).status, 200, 'open on its first day');
  await setPhases([['desktop', '2020-01-01', '2020-01-31']]);
  assert.equal((await answer(ben, 'desktop-members', 'desktop', 'skip')).status, 200, 'a phase that has ended still takes answers');
});

test('with Pilot points on: 2 for an item, 2 more when nobody had tested it on that device; Skip takes them back', async () => {
  await switchTo('beta_points', true);
  const first = await answer(ben, 'desktop-rooms', 'desktop', 'works');
  assert.equal(first.body.points, 4);
  assert.equal(first.body.untested, true);
  assert.equal((await live(ben, 'to_test_done'))[0].device, 'desktop');
  const second = await answer(ann, 'desktop-rooms', 'desktop', 'problem', 'Join did nothing');
  assert.equal(second.body.points, 2, 'Ben tested it first');
  assert.equal((await answer(ann, 'desktop-rooms', 'desktop', 'works')).body.points, 0, 'changing between finished answers earns nothing more');
  assert.equal((await answer(ann, 'desktop-rooms', 'desktop', 'skip')).status, 200);
  assert.equal((await live(ann, 'to_test_done')).filter((e) => e.source_id === `${ann.id}:desktop-rooms:desktop`).length, 0, 'Skip takes the points back');
  assert.equal((await live(ben, 'to_test_done')).length, 1, 'Ann’s Skip never touches Ben’s points');
  const back = await answer(ann, 'desktop-rooms', 'desktop', 'works');
  assert.equal(back.body.points, 2, 'finishing it again earns its 2 again, once');
});

test('the multiplier for this phase’s device applies; another device doesn’t get it', async () => {
  await setPhases([['desktop', day(-3), day(20)], ['mobile', day(21), day(30)], ['tablet', day(31), day(40)], ['release_candidate', day(41), day(50)]]);
  const cara = await person();
  const r = await answer(cara, 'desktop-events', 'desktop', 'works');
  assert.equal(r.body.points, 8, '(2 + 2) × 2 on a computer in the Desktop phase');
  const entry = (await live(cara, 'to_test_done'))[0];
  assert.equal(entry.base_points, 2);
  assert.equal(entry.boost, 'phase_focus');
  assert.equal((await answer(cara, 'desktop-events', 'tablet', 'works')).body.points, 4, 'no ×2 on a tablet in January');
});

test('To test points stop at 20 a day', async () => {
  const dan = await person();
  const ids = (await get(dan, '/m/beta-to-test/items?phase=desktop')).body.items.map((i) => i.id);
  for (const id of ids.slice(0, 8)) await answer(dan, id, 'desktop', 'works');
  assert.equal(await sum(dan), 20);
  const used = (await get(dan, '/m/beta-to-test/items?phase=desktop')).body.used_today;
  assert.equal(used, 20);
});

test('finishing every item of a phase on one device earns +10 once', async () => {
  const eve = await person();
  const ids = (await get(eve, '/m/beta-to-test/items?phase=desktop')).body.items.map((i) => i.id);
  let last;
  for (const id of ids) last = await answer(eve, id, 'mobile', 'works');
  assert.equal(last.body.phase_done, true);
  assert.equal((await live(eve, 'phase_complete')).length, 1);
  assert.equal((await live(eve, 'phase_complete'))[0].source_id, `${eve.id}:desktop:mobile`);
  const p = (await get(eve, '/m/beta-to-test/progress')).body;
  assert.equal(p.total, 13);
  assert.equal(p.done.mobile, 13);
});

test('the Super Admin adds, changes and retires items (audited); members can’t', async () => {
  assert.equal((await post(ann, '/m/beta-to-test/items', { phase_id: 'desktop', title: 'X' })).status, 403);
  assert.equal((await post(boss, '/m/beta-to-test/items', { phase_id: 'desktop', title: '' })).status, 400);
  assert.equal((await post(boss, '/m/beta-to-test/items', { phase_id: 'desktop', title: 'Try it', link: 'https://elsewhere.example' })).status, 400);
  const add = await post(boss, '/m/beta-to-test/items', { phase_id: 'mobile', title: 'Install on your phone', steps: 'Add to Home Screen.', link: '/help' });
  assert.equal(add.status, 200);
  const id = add.body.id;
  assert.match(id, /^mobile-[0-9a-f]{8}$/);
  assert.equal((await put(boss, `/m/beta-to-test/items/${id}`, { title: 'Install the app on your phone' })).status, 200);
  assert.equal((await put(ann, `/m/beta-to-test/items/${id}`, { title: 'Mine' })).status, 403);
  const list = (await get(boss, '/m/beta-to-test/items?phase=mobile')).body;
  assert.equal(list.can_edit, true);
  assert.equal(list.items[0].title, 'Install the app on your phone');
  assert.equal((await post(boss, `/m/beta-to-test/items/${id}/retire`, { retired: true })).status, 200);
  assert.equal((await get(ann, '/m/beta-to-test/items?phase=mobile')).body.total, 0, 'retired items leave the list');
  assert.equal((await answer(ann, id, 'mobile', 'works')).status, 409);
  assert.equal((await get(boss, '/m/beta-to-test/items?phase=mobile')).body.items[0].retired, true, 'the Super Admin still sees it');
  const audits = (await w.db.prepare("select action from audit_log where target_kind = 'beta_to_test_item' and target_id = ?1 order by id").bind(id).all()).results.map((r) => r.action);
  assert.deepEqual(audits, ['beta_to_test_add', 'beta_to_test_edit', 'beta_to_test_retire']);
});

