// Guided tour and link descriptions (migrations/0057_guided_tour.sql, src/modules/tour.js). Both switches start off.
// On: each member's place in the tour is kept so it resumes; finishing, skipping and replaying are recorded; the two
// Settings choices are saved; the Super Admin's welcome funnel counts members who finished the tour.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-gt' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `gt${n}@example.test`, `Touring ${n}`, `gtperson${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();

let boss; let ann; let ben;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  ann = await person();
  ben = await person();
});
after(async () => { await w?.mf.dispose(); });

test('both switches start off: nothing is saved', async () => {
  for (const id of ['guided_tour', 'link_hints']) {
    assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first()).enabled, 0, id);
  }
  const me = (await get(ann, '/tour/me')).body;
  assert.deepEqual({ ...me }, { step: 0, finished: false, skipped: false, show_tour: true, show_hints: true, tour_on: false, hints_on: false });
  assert.equal((await put(ann, '/tour/me', { step: 2 })).status, 400);
  assert.equal(await w.db.prepare('select count(*) as n from member_tour').first().then((r) => r.n), 0);
});

test('on: the place is kept and resumed; bad steps are refused; signed-out callers are refused', async () => {
  await switchTo('guided_tour', true);
  assert.equal((await put(null, '/tour/me', { step: 1 })).status, 401);
  assert.equal((await put(ann, '/tour/me', { step: 3 })).status, 200);
  assert.equal((await get(ann, '/tour/me')).body.step, 3);
  assert.equal((await put(ann, '/tour/me', { step: 99 })).status, 400);
  assert.equal((await put(ann, '/tour/me', { step: 1.5 })).status, 400);
  // Link descriptions are still off: that choice can't be saved yet.
  assert.equal((await put(ann, '/tour/me', { show_hints: false })).status, 400);
});

test('finished counts in the Super Admin’s welcome funnel; skipping doesn’t; replay starts again', async () => {
  await switchTo('code_of_conduct', true); // the funnel is read only while the Code of Conduct is on
  const funnel = async () => (await get(boss, '/admin/welcome-funnel')).body.funnel.finished_tour;
  const before = await funnel();
  assert.equal(typeof before, 'number');
  await put(ben, '/tour/me', { skipped: true });
  assert.equal(await funnel(), before);
  assert.equal((await get(ben, '/tour/me')).body.skipped, true);
  await put(ann, '/tour/me', { step: 7, finished: true });
  assert.equal(await funnel(), before + 1);
  const r = await put(ann, '/tour/me', { restart: true });
  assert.equal(r.body.step, 0);
  assert.equal(r.body.finished, false);
  assert.equal(await funnel(), before);
});

test('Settings: show the tour and show link descriptions are saved per member', async () => {
  await switchTo('link_hints', true);
  assert.equal((await put(ann, '/tour/me', { show_tour: false, show_hints: false })).status, 200);
  const me = (await get(ann, '/tour/me')).body;
  assert.equal(me.show_tour, false);
  assert.equal(me.show_hints, false);
  assert.equal((await put(ann, '/tour/me', { show_hints: 'no' })).status, 400);
  assert.equal((await get(ben, '/tour/me')).body.show_hints, true, 'others keep the default');
});

test('View as: nothing is saved', async () => {
  await switchTo('view_as', true);
  const r = await w.call('/tour/me', { method: 'PUT', token: boss.token, body: { step: 2 }, headers: { 'X-View-As': 'community' } });
  assert.ok(r.status === 403 || r.status === 400, String(r.status));
});
