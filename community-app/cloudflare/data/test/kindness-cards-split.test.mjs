// The Kindness Code in four cards (KC-004; migrations/0086_kindness_cards_split.sql). Switch kindness_cards_split starts
// off, folded under code_of_conduct. It only changes how the agree screen is laid out in the app, so the data service
// keeps nothing new: the switch row, the catalog both Super Admin areas read, and the toggle. The agreement itself is the
// same with the switch on or off (the same /conduct/agree, the same version). No 500 before the migration runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const ID = 'kindness_cards_split';
let w;
let n = 0;
async function person({ role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-k4' + String(++n).padStart(4, '0') + 'd'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `k4-${n}@example.test`, `Person ${n}`, `k4person${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const catalogEntry = async (who) => (await get(who, '/admin/modules/catalog')).body.modules.find((m) => m.id === ID);

let boss; let ann; let ben;
before(async () => {
  w = await startWorker();
  boss = await person({ role: 'super_admin' });
  ann = await person();
  ben = await person();
});
after(async () => { await w?.mf.dispose(); });

test('registered like every off-to-start switch: seeded off by 0086, in SEEDED_OFF, a feature of code_of_conduct', async () => {
  const sql = readFileSync(root + 'migrations/0086_kindness_cards_split.sql', 'utf8');
  assert.match(sql, /insert or ignore into community_modules \(id, enabled\) values \('kindness_cards_split', 0\);/);
  assert.ok(!/create table|alter table/i.test(sql), 'layout only: no table or column');
  assert.ok(SEEDED_OFF.has(ID));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === ID);
  assert.deepEqual({ defaultOn: entry?.defaultOn, level: entry?.level, parent: entry?.parent, gate: entry?.gate, group: entry?.group },
    { defaultOn: false, level: 'feature', parent: 'code_of_conduct', gate: 'code_of_conduct', group: 'signin' });
  assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(ID).first()).enabled, 0);
});

test('the Super Admin site lists it off; the Super Admin can turn it on and off, and each change is audited', async () => {
  const off = await catalogEntry(boss);
  assert.deepEqual({ on: off.on, effective: off.effective }, { on: false, effective: false });
  assert.equal((await post(ann, `/admin/modules/${ID}`, { on: true })).status, 403, 'a member cannot');
  assert.equal((await post(boss, `/admin/modules/${ID}`, { on: true })).status, 200);
  assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(ID).first()).enabled, 1);
  // Folded under the Kindness Code: on by itself, it counts only while code_of_conduct is on.
  await setSwitch('code_of_conduct', false);
  assert.deepEqual(await catalogEntry(boss).then((m) => ({ on: m.on, effective: m.effective })), { on: true, effective: false });
  await setSwitch('code_of_conduct', true);
  assert.equal((await catalogEntry(boss)).effective, true);
  const modules = (await get(ann, '/modules')).body;
  assert.deepEqual(modules.find((m) => m.id === ID), { id: ID, enabled: true }, 'the app reads it like every switch');
  assert.equal((await post(boss, `/admin/modules/${ID}`, { on: false })).status, 200);
  const lines = (await w.db.prepare("select summary from audit_log where area = 'module' and summary like ?1").bind(`%${ID}%`).all()).results;
  assert.equal(lines.length, 2);
});

test('the agreement is the same with the switch on or off: the same route, the same version', async () => {
  await setSwitch('code_of_conduct', true);
  await setSwitch(ID, false);
  const offStatus = (await get(ann, '/conduct/status')).body;
  const r1 = await post(ann, '/conduct/agree', { version: offStatus.version });
  assert.equal(r1.status, 200);
  await setSwitch(ID, true);
  const onStatus = (await get(ben, '/conduct/status')).body;
  assert.equal(onStatus.version, offStatus.version);
  const r2 = await post(ben, '/conduct/agree', { version: onStatus.version });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.version, r1.body.version);
  // With Version 2 on too, the split cards post Version 2, exactly like the single card.
  await setSwitch('kindness_code_v2', true);
  const v2 = (await get(ann, '/conduct/status')).body;
  assert.deepEqual({ version: v2.version, agreed: v2.agreed, previous_version: v2.previous_version }, { version: '2', agreed: false, previous_version: '1' });
  assert.equal((await post(ann, '/conduct/agree', { version: '2' })).status, 200);
  await setSwitch('kindness_code_v2', false);
  await setSwitch(ID, false);
});

test('before the migration (no kindness_cards_split row): no 500, it reads as off everywhere', async () => {
  await w.db.prepare('delete from community_modules where id = ?1').bind(ID).run();
  try {
    const m = await get(ann, '/modules');
    assert.equal(m.status, 200);
    assert.equal(m.body.find((x) => x.id === ID), undefined, 'no row: the app reads its default, off (MODULES_OFF_BY_DEFAULT)');
    const c = await get(boss, '/admin/modules/catalog');
    assert.equal(c.status, 200);
    assert.deepEqual(await catalogEntry(boss).then((x) => ({ on: x.on, set: x.set, effective: x.effective })), { on: false, set: false, effective: false });
    assert.equal((await get(ann, '/conduct/status')).status, 200);
  } finally {
    await w.db.prepare("insert or ignore into community_modules (id, enabled) values ('kindness_cards_split', 0)").run();
  }
});
