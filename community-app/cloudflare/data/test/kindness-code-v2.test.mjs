// Kindness Code Version 2 (KC-002; migrations/0081_kindness_code_v2.sql, src/modules/conduct.js). Switch kindness_code_v2
// starts off, folded under code_of_conduct. Off: the current version is 1 and nothing changes. On: the current version is
// 2; a member who agreed to Version 1 must agree again, once, and /conduct/status names the version they agreed to before;
// agreeing to Version 2 records the version and time and writes one audit line. No 500 before the migration runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { CONDUCT_VERSION_V1, CONDUCT_VERSION_V2, V2_AGREED_ACTION, currentConductVersion } from '../src/modules/conduct.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

let w;
let n = 0;
async function person({ role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-k2' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `k2-${n}@example.test`, `Person ${n}`, `k2person${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (id, on) => w.db.prepare('update community_modules set enabled = ?1 where id = ?2').bind(on ? 1 : 0, id).run();
const audits = (who) => w.db.prepare('select actor_id, area, action, target_kind, target_id, detail, summary from audit_log where action = ?1 and target_id = ?2')
  .bind(V2_AGREED_ACTION, who.id).all().then((r) => r.results);

let boss; let ann; let ben;
before(async () => {
  w = await startWorker();
  boss = await person({ role: 'super_admin' });
  ann = await person();
  ben = await person();
});
after(async () => { await w?.mf.dispose(); });

test('the versions: 1 and 2, each matching its file; Version 2 has the card-only lines and the AI Moderator', () => {
  assert.equal(CONDUCT_VERSION_V1, '1');
  assert.equal(CONDUCT_VERSION_V2, '2');
  const v2 = readFileSync(root + '../../src/legal/code-of-conduct.md', 'utf8');
  assert.match(v2, /^Version: 2$/m);
  assert.match(v2, /Status: DRAFT, not in effect until the owner approves it/);
  for (const line of ['- Begin and end every interaction with kindness.', "- Don't treat anyone with rudeness or contempt.", '- If you see someone being mistreated, speak up or report it.',
    'AI Moderator', '## The five levels', '[Community Standards](/community-standards)', 'within 14 days', 'up to 7 days', 'Signing in again wakes it',
    "on credits in other people's projects", 'not even our Super Admin']) assert.ok(v2.includes(line), line);
  assert.ok(!v2.includes('usually within 48 hours'), 'the old "48 hours" promise is gone');
  assert.ok(!/removing content/.test(v2), '"removing content" is no longer a level');
});

test('registered like every off-to-start switch: seeded off by 0081, in SEEDED_OFF, folded under code_of_conduct', async () => {
  const sql = readFileSync(root + 'migrations/0081_kindness_code_v2.sql', 'utf8');
  assert.match(sql, /insert or ignore into community_modules \(id, enabled\) values \('kindness_code_v2', 0\);/);
  assert.ok(SEEDED_OFF.has('kindness_code_v2'));
  const entry = MODULE_CATALOG.modules.find((m) => m.id === 'kindness_code_v2');
  assert.equal(entry?.defaultOn, false);
  assert.equal(entry?.gate, 'code_of_conduct');
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'kindness_code_v2'").first()).enabled, 0);
});

test('switch off (code_of_conduct on): the current version is 1, exactly as before; agreeing to 2 is refused', async () => {
  await setSwitch('code_of_conduct', true);
  assert.equal(await currentConductVersion({ DB: w.db }), '1');
  const s = await get(ann, '/conduct/status');
  assert.deepEqual({ on: s.body.on, version: s.body.version, agreed: s.body.agreed, previous_version: s.body.previous_version }, { on: true, version: '1', agreed: false, previous_version: null });
  assert.equal((await post(ann, '/conduct/agree', { version: '2' })).status, 409);
  const r = await post(ann, '/conduct/agree', { version: '1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.version, '1');
  assert.equal((await get(ann, '/conduct/status')).body.agreed, true);
  // Version 1 writes no audit line (unchanged).
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where action like 'conduct%'").first()).n, 0);
});

test('switch on: a member who agreed to Version 1 must agree to Version 2, once; status names the old version', async () => {
  await setSwitch('kindness_code_v2', true);
  const s = await get(ann, '/conduct/status');
  assert.deepEqual({ on: s.body.on, version: s.body.version, agreed: s.body.agreed, previous_version: s.body.previous_version }, { on: true, version: '2', agreed: false, previous_version: '1' });
  assert.equal((await post(ann, '/conduct/agree', { version: '1' })).status, 409, 'Version 1 can no longer be agreed to');
  const r = await post(ann, '/conduct/agree', { version: '2' });
  assert.equal(r.status, 200);
  assert.equal(r.body.version, '2');
  assert.match(r.body.agreed_at, /^\d{4}-\d{2}-\d{2}T/);
  const after1 = await get(ann, '/conduct/status');
  assert.deepEqual({ agreed: after1.body.agreed, previous_version: after1.body.previous_version }, { agreed: true, previous_version: null });
  // Agreeing again changes nothing: the first time and one audit line are kept.
  const again = await post(ann, '/conduct/agree', { version: '2' });
  assert.equal(again.body.agreed_at, r.body.agreed_at);
  const rows = (await w.db.prepare('select version from conduct_agreements where profile_id = ?1 order by version').bind(ann.id).all()).results;
  assert.deepEqual(rows.map((x) => x.version), ['1', '2'], 'both agreements are kept, each with its version and time');
  const lines = await audits(ann);
  assert.equal(lines.length, 1);
  assert.deepEqual({ actor: lines[0].actor_id, area: lines[0].area, kind: lines[0].target_kind, target: lines[0].target_id }, { actor: ann.id, area: 'members', kind: 'member', target: ann.id });
  assert.deepEqual(JSON.parse(lines[0].detail), { version: '2', previous_version: '1' });
  // The audit line holds ids and versions only.
  assert.ok(!/example\.test|Person \d/.test(JSON.stringify(lines[0])));
});

test('switch on: a member who never agreed is asked for Version 2 as a first agreement (no "updated" note)', async () => {
  const s = await get(ben, '/conduct/status');
  assert.deepEqual({ version: s.body.version, agreed: s.body.agreed, previous_version: s.body.previous_version }, { version: '2', agreed: false, previous_version: null });
  assert.equal((await post(ben, '/conduct/agree', { version: '2' })).status, 200);
  const lines = await audits(ben);
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0].detail), { version: '2', previous_version: null });
});

test('switch on: the Super Admin counts members against Version 2; View as is still refused', async () => {
  const f = await get(boss, '/admin/welcome-funnel');
  assert.equal(f.status, 200);
  assert.equal(f.body.version, '2');
  assert.equal(f.body.funnel.agreed_current, 2);
  const byV = Object.fromEntries(f.body.by_version.map((x) => [x.version, x.count]));
  assert.deepEqual(byV, { 1: 1, 2: 2 });
  await setSwitch('view_as', true);
  const r = await w.call('/conduct/agree', { method: 'POST', token: boss.token, body: { version: '2' }, headers: { 'X-View-As': 'community' } });
  assert.equal(r.status, 403);
  await setSwitch('view_as', false);
});

test('folded under code_of_conduct: with the Kindness Code off, Version 2 on asks nobody', async () => {
  await setSwitch('code_of_conduct', false);
  const s = await get(boss, '/conduct/status');
  assert.deepEqual({ on: s.body.on, agreed: s.body.agreed }, { on: false, agreed: true });
  assert.equal(await currentConductVersion({ DB: w.db }), '1', 'the gate is closed, so Version 2 counts as off');
  await setSwitch('code_of_conduct', true);
});

test('switch back off: Version 1 is current again and members who agreed to it are not asked', async () => {
  await setSwitch('kindness_code_v2', false);
  assert.equal((await get(ann, '/conduct/status')).body.agreed, true);
  const s = await get(ben, '/conduct/status');
  assert.deepEqual({ version: s.body.version, agreed: s.body.agreed, previous_version: s.body.previous_version }, { version: '1', agreed: false, previous_version: '2' });
});

test('before the migration (no kindness_code_v2 row): no 500, the Code stays at Version 1', async () => {
  await w.db.prepare("delete from community_modules where id = 'kindness_code_v2'").run();
  try {
    const s = await get(ann, '/conduct/status');
    assert.equal(s.status, 200);
    assert.equal(s.body.version, '1');
    assert.equal((await post(boss, '/conduct/agree', { version: '1' })).status, 200);
    assert.equal((await get(boss, '/admin/welcome-funnel')).status, 200);
  } finally {
    await w.db.prepare("insert or ignore into community_modules (id, enabled) values ('kindness_code_v2', 0)").run();
  }
});
