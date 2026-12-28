// The Community Code of Conduct (migrations/0053_code_of_conduct.sql, src/modules/conduct.js). The switch starts off and
// off nobody needs to agree. On, a member who hasn't agreed to the current version must; agreeing records the member, the
// version and when. A stale version is refused. The Super Admin reads counts only (per version, and the welcome funnel).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
// With kindness_code_v2 off (it starts off), the current version is Version 1: these tests run against it unchanged.
// Version 2 and the re-accept are in kindness-code-v2.test.mjs (KC-002).
import { CONDUCT_VERSION_V1 as CONDUCT_VERSION, CONDUCT_VERSION_V2 } from '../src/modules/conduct.js';

let w;
let n = 0;
async function person({ role = 'member', ai = 0, deleted = false } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-cc' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, is_ai, deleted_at) values (?1, ?2, ?3, ?4, ?5, '', ?6, ?7)")
      .bind(id, `cc${n}@example.test`, `Person ${n}`, `ccperson${n}`, role, ai, deleted ? '2026-12-01T00:00:00.000Z' : null),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'code_of_conduct'").bind(on ? 1 : 0).run();

let boss; let ann; let ben; let bot;
before(async () => {
  w = await startWorker();
  boss = await person({ role: 'super_admin' });
  ann = await person();
  ben = await person();
  bot = await person({ ai: 1 });
  await person({ deleted: true });
});
after(async () => { await w?.mf.dispose(); });

test('the worker’s versions match the "Version:" lines of src/legal/code-of-conduct-v1.md and code-of-conduct.md', () => {
  const version = (file) => /^[\s*-]*\**Version:\**\s*([^\s(]+)/m.exec(readFileSync(root + '../../src/legal/' + file, 'utf8'))?.[1];
  assert.equal(version('code-of-conduct-v1.md'), CONDUCT_VERSION);
  assert.equal(version('code-of-conduct.md'), CONDUCT_VERSION_V2);
});

test('the switch starts off: nobody needs to agree, and agreeing is refused', async () => {
  const row = await w.db.prepare("select enabled from community_modules where id = 'code_of_conduct'").first();
  assert.equal(row.enabled, 0);
  const s = await get(ann, '/conduct/status');
  assert.equal(s.status, 200);
  assert.deepEqual({ on: s.body.on, agreed: s.body.agreed }, { on: false, agreed: true });
  const r = await post(ann, '/conduct/agree', { version: CONDUCT_VERSION });
  assert.equal(r.status, 400);
  assert.equal((await w.db.prepare('select count(*) as n from conduct_agreements').first()).n, 0);
});

test('signed out: status and agree need a session', async () => {
  assert.equal((await get(null, '/conduct/status')).status, 401);
  assert.equal((await post(null, '/conduct/agree', { version: CONDUCT_VERSION })).status, 401);
});

test('on: a member who hasn’t agreed must; agreeing records the version and time once', async () => {
  await switchTo(true);
  const before1 = await get(ann, '/conduct/status');
  assert.deepEqual({ on: before1.body.on, agreed: before1.body.agreed, version: before1.body.version }, { on: true, agreed: false, version: CONDUCT_VERSION });
  const r = await post(ann, '/conduct/agree', { version: CONDUCT_VERSION });
  assert.equal(r.status, 200);
  assert.equal(r.body.version, CONDUCT_VERSION);
  assert.match(r.body.agreed_at, /^\d{4}-\d{2}-\d{2}T/);
  const again = await post(ann, '/conduct/agree', { version: CONDUCT_VERSION });
  assert.equal(again.body.agreed_at, r.body.agreed_at, 'agreeing twice keeps the first time');
  const after1 = await get(ann, '/conduct/status');
  assert.equal(after1.body.agreed, true);
  assert.equal((await w.db.prepare('select count(*) as n from conduct_agreements where profile_id = ?1').bind(ann.id).first()).n, 1);
  // Someone else still has to agree.
  assert.equal((await get(ben, '/conduct/status')).body.agreed, false);
});

test('on: a version that isn’t the current one is refused (no agreeing to text you didn’t see)', async () => {
  const r = await post(ben, '/conduct/agree', { version: 'old' });
  assert.equal(r.status, 409);
  const none = await post(ben, '/conduct/agree', {});
  assert.equal(none.status, 409);
  assert.equal((await get(ben, '/conduct/status')).body.agreed, false);
});

test('a new version asks everyone again: an agreement to an older one doesn’t count', async () => {
  await w.db.prepare("insert into conduct_agreements (profile_id, version) values (?1, '0')").bind(ben.id).run();
  assert.equal((await get(ben, '/conduct/status')).body.agreed, false);
});

test('View as: agreeing is refused and nothing is recorded', async () => {
  await w.db.prepare("update community_modules set enabled = 1 where id = 'view_as'").run();
  const r = await w.call('/conduct/agree', { method: 'POST', token: boss.token, body: { version: CONDUCT_VERSION }, headers: { 'X-View-As': 'community' } });
  assert.equal(r.status, 403);
  assert.equal((await w.db.prepare('select count(*) as n from conduct_agreements where profile_id = ?1').bind(boss.id).first()).n, 0);
  await w.db.prepare("update community_modules set enabled = 0 where id = 'view_as'").run();
});

test('the Super Admin reads counts only: per version and the welcome funnel; members can’t', async () => {
  assert.equal((await get(ann, '/admin/welcome-funnel')).status, 403);
  const r = await get(boss, '/admin/welcome-funnel');
  assert.equal(r.status, 200);
  assert.equal(r.body.version, CONDUCT_VERSION);
  const byV = Object.fromEntries(r.body.by_version.map((x) => [x.version, x.count]));
  assert.equal(byV[CONDUCT_VERSION], 1);
  assert.equal(byV['0'], 1);
  // Real members only: the AI account and the deleted one aren't counted.
  assert.equal(r.body.funnel.signed_up, 3);
  assert.equal(r.body.funnel.agreed_current, 1);
  assert.equal(typeof r.body.funnel.completed_profile, 'number');
  // Nothing in the answer names anyone.
  const text = JSON.stringify(r.body);
  for (const who of [ann, ben, boss]) assert.ok(!text.includes(who.id));
  assert.ok(!/example\.test|Person \d/.test(text));
});

test('the welcome funnel is closed while the switch is off, and never fails before migration 0053', async () => {
  await switchTo(false);
  const off = await get(boss, '/admin/welcome-funnel');
  assert.equal(off.status, 404);
  assert.equal(off.body.error, 'module_off');
  // A database without the agreements table (migration 0053 not applied): with the switch on, the counts read as not counted.
  await switchTo(true);
  await w.db.prepare('alter table conduct_agreements rename to conduct_agreements_hidden').run();
  try {
    const r = await get(boss, '/admin/welcome-funnel');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.by_version, []);
    assert.equal(r.body.funnel.agreed_current, null);
    assert.equal(r.body.funnel.signed_up, 3);
    await switchTo(false);
    assert.equal((await get(boss, '/admin/welcome-funnel')).status, 404);
  } finally {
    await w.db.prepare('alter table conduct_agreements_hidden rename to conduct_agreements').run();
  }
});

// KC-001 (Dec 19, 2026): the owner kept the Code at version 1. A version bump still asks once more: a member who agreed only
// to an older version (a fake '0' here) must agree to the current one; the older row stays (kept for good) beside the new one.
test('a version bump (fake older version 0): the member must agree again; both rows are kept', async () => {
  assert.equal(CONDUCT_VERSION, '1');
  await switchTo(true);
  const cara = await person();
  await w.db.prepare("insert into conduct_agreements (profile_id, version, agreed_at) values (?1, '0', '2026-12-18T12:00:00.000Z')").bind(cara.id).run();
  const s = await get(cara, '/conduct/status');
  assert.deepEqual({ on: s.body.on, agreed: s.body.agreed, version: s.body.version }, { on: true, agreed: false, version: '1' });
  assert.equal((await post(cara, '/conduct/agree', { version: '0' })).status, 409, 'agreeing to the old version is refused');
  const r = await post(cara, '/conduct/agree', { version: '1' });
  assert.equal(r.status, 200);
  assert.equal((await get(cara, '/conduct/status')).body.agreed, true);
  const rows = (await w.db.prepare('select version, agreed_at from conduct_agreements where profile_id = ?1 order by version').bind(cara.id).all()).results;
  assert.deepEqual(rows.map((x) => x.version), ['0', '1']);
  assert.equal(rows[0].agreed_at, '2026-12-18T12:00:00.000Z');
});

test('Version 1 is kept word for word, without the card-only lines; the status comment records them', () => {
  const md = readFileSync(root + '../../src/legal/code-of-conduct-v1.md', 'utf8');
  assert.match(md, /^Version: 1$/m);
  assert.ok(!md.includes('- Begin and end every interaction with kindness.'));
  assert.ok(!md.includes("- Don't treat anyone with rudeness or contempt."));
  assert.match(md, /^## The Dos\n\n- Treat every member with respect/m);
  assert.match(md, /^## The Don'ts\n\n- Don't harass, threaten, bully, or demean anyone/m);
  assert.ok(md.includes('Never share anything sexual involving minors. This is reported to authorities immediately.'));
  assert.match(md, /The full Code stays at version 1\s+\(owner, 2026-12-19\)\. The Kindness Code card adds "Begin and end every interaction with kindness" and "Don't treat anyone\s+with rudeness or contempt" as card-only wording, approved by the owner on 2026-12-19/);
});
