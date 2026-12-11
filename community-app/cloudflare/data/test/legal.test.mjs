// Legal policies on the data service (data-worker/src/modules/legal.js, migrations/0008_policy_acceptances.sql):
// Supabase's record_policy_acceptance and the policy_acceptances row rules (files 73 and 74), the append-only record,
// what an account deletion leaves, and the data move carrying staging's acceptances.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { schema, translateRow, loadOrder, buildFiles, tablesToMove } from '../tools/move-data/lib.mjs';

let w;
let n = 0;

async function person(worker, { name = 'Test Person', role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'leg' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await worker.db.batch([
    worker.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `lg${n}@example.test`, name, 'lg' + n, role, ''),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle: 'lg' + n };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const setModule = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('legal_policies', ?1)").bind(on ? 1 : 0).run();
const accept = (who, body) => post(who, '/legal/acceptances', body);
const rowsOf = async (id) => (await w.db.prepare('select * from policy_acceptances where profile_id = ?1 order by id').bind(id).all()).results;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const DAY = 86400e3;
const near = (iso, ms = 60e3) => Math.abs(Date.parse(iso) - Date.now()) < ms;
const check = (name) => [`new row for relation "policy_acceptances" violates check constraint "policy_acceptances_${name}_check"`];

let admin; let mod; let ann; let ben;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
  mod = await person(w, { name: 'Mo Moderator', role: 'moderator' });
  ann = await person(w, { name: 'Ann Accepts' });
  ben = await person(w, { name: 'Ben Browses' });
});
after(async () => { await w?.mf.dispose(); });

test('a fresh database has the switch, off, and the policies refuse acceptances until it is on (even for moderators)', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'legal_policies'").first()).enabled, 0);
  const terms = { policy: 'terms', policy_version: '0.1', accepted_at: new Date().toISOString(), source: 'join' };
  assert.deepEqual(errors(await accept(ann, terms)), ["The policies aren't published yet."]);
  assert.deepEqual(errors(await accept(mod, terms)), ["The policies aren't published yet."]);
  assert.deepEqual(errors(await accept(admin, terms)), ["The policies aren't published yet."]);
  // A missing row is off too (coalesce(enabled, false)), unlike most switches.
  await w.db.prepare("delete from community_modules where id = 'legal_policies'").run();
  assert.deepEqual(errors(await accept(ann, terms)), ["The policies aren't published yet."]);
  // A visitor is asked to sign in first, switch or not.
  const visitor = await accept(null, terms);
  assert.equal(visitor.status, 401);
  assert.deepEqual(errors(visitor), ['Sign in first.']);
  assert.equal((await w.db.prepare('select count(*) as n from policy_acceptances').first()).n, 0);
});

test('records the signed-in member\'s acceptance with the time rule, a trimmed version and source join by default', async () => {
  await setModule(true);
  const twoDays = ago(2 * DAY);
  const r = await accept(ann, { policy: 'terms', policy_version: '  0.1  ', accepted_at: twoDays, source: 'join' });
  assert.equal(r.status, 200);
  assert.equal(r.body, null);
  assert.equal((await accept(ann, { policy: 'privacy', policy_version: '0.1', accepted_at: new Date(Date.now() + 365 * DAY).toISOString(), source: 'join' })).status, 200);
  assert.equal((await accept(ann, { policy: 'deletion', policy_version: '0.1', accepted_at: new Date(Date.now() + 2 * 60e3).toISOString(), source: 'join_google' })).status, 200);
  assert.equal((await accept(ann, { policy: 'terms', policy_version: '0.2', accepted_at: ago(31 * DAY), source: 'lab_application' })).status, 200);
  assert.equal((await accept(ann, { policy: 'privacy', policy_version: '0.2', accepted_at: null })).status, 200);
  const rows = await rowsOf(ann.id);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((x) => [x.policy, x.policy_version, x.source]),
    [['terms', '0.1', 'join'], ['privacy', '0.1', 'join'], ['deletion', '0.1', 'join_google'], ['terms', '0.2', 'lab_application'], ['privacy', '0.2', 'join']]);
  assert.equal(rows[0].accepted_at, twoDays, 'a time from the last 30 days is kept');
  assert.ok(near(rows[1].accepted_at), 'a time in the future becomes now');
  assert.ok(near(rows[2].accepted_at) && Date.parse(rows[2].accepted_at) <= Date.now(), 'a few minutes ahead is kept, but no later than now');
  assert.ok(near(rows[3].accepted_at), 'older than 30 days becomes now');
  assert.ok(near(rows[4].accepted_at), 'no time is now');
  for (const x of rows) { assert.ok(near(x.recorded_at)); assert.equal(typeof x.id, 'number'); }
});

test('refuses what the table refuses, in Postgres\'s words, and a bad time before the switch', async () => {
  assert.deepEqual(errors(await accept(ben, { policy: 'cookies', policy_version: '0.1' })), check('policy'));
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: '   ' })), check('policy_version'));
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: 'v'.repeat(41) })), check('policy_version'));
  assert.equal((await accept(ben, { policy: 'terms', policy_version: 'é'.repeat(40) })).status, 200, '40 characters is fine, counted as characters');
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: '0.1', source: 'twitter' })), check('source'));
  assert.deepEqual(errors(await accept(ben, { policy_version: '0.1' })), ['null value in column "policy" of relation "policy_acceptances" violates not-null constraint']);
  assert.deepEqual(errors(await accept(ben, { policy: 'terms' })), ['null value in column "policy_version" of relation "policy_acceptances" violates not-null constraint']);
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: '0.1', source: null })), ['null value in column "source" of relation "policy_acceptances" violates not-null constraint']);
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: '0.1', accepted_at: 'yesterday' })), ['invalid input syntax for type timestamp with time zone: "yesterday"']);
  await setModule(false);
  assert.deepEqual(errors(await accept(ben, { policy: 'terms', policy_version: '0.1', accepted_at: 'yesterday' })), ['invalid input syntax for type timestamp with time zone: "yesterday"']);
  await setModule(true);
  assert.equal((await rowsOf(ben.id)).length, 1);
});

test('a member sees only their own acceptances, newest first; the Super Admin sees everyone\'s; visitors nothing', async () => {
  const mine = await get(ann, '/legal/acceptances');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.length, 5);
  assert.ok(mine.body.every((x) => x.profile_id === ann.id));
  assert.deepEqual(Object.keys(mine.body[0]).sort(), ['accepted_at', 'id', 'policy', 'policy_version', 'profile_id', 'recorded_at', 'source']);
  assert.equal(mine.body.at(-1).policy_version, '0.1');
  assert.equal(mine.body.at(-1).policy, 'terms', 'the one accepted two days ago comes last');
  assert.equal((await get(ann, `/legal/acceptances?member=${ben.id}`)).body.length, 5, 'a member can\'t ask for someone else\'s');
  assert.deepEqual((await get(mod, '/legal/acceptances')).body, []);
  const all = await get(admin, '/legal/acceptances');
  assert.equal(all.body.length, 6);
  assert.deepEqual((await get(admin, `/legal/acceptances?member=${ben.id}`)).body.map((x) => x.profile_id), [ben.id]);
  assert.equal((await get(null, '/legal/acceptances')).status, 401);
});

test('the record is append-only: no change or removal, even straight in the database; adding still works', async () => {
  const id = (await rowsOf(ann.id))[0].id;
  await assert.rejects(w.db.prepare("update policy_acceptances set policy_version = '9' where id = ?1").bind(id).run(), /permission denied for table policy_acceptances/);
  await assert.rejects(w.db.prepare('update policy_acceptances set profile_id = null where id = ?1').bind(id).run(), /permission denied/, 'emptying profile_id by hand is refused while the profile exists');
  await assert.rejects(w.db.prepare('delete from policy_acceptances where id = ?1').bind(id).run(), /permission denied for table policy_acceptances/);
  await assert.rejects(w.db.prepare('delete from policy_acceptances').run(), /permission denied/);
  await w.db.prepare("insert into policy_acceptances (profile_id, policy, policy_version, source) values (?1, 'terms', '0.1', 'join')").bind(ben.id).run();
  assert.equal((await rowsOf(ben.id)).length, 2);
  assert.equal((await rowsOf(ann.id)).length, 5);
});

test('an account deletion keeps the acceptances, tied to the "Deleted member" profile', async () => {
  const cy = await person(w, { name: 'Cy Closes' });
  assert.equal((await accept(cy, { policy: 'terms', policy_version: '0.1' })).status, 200);
  assert.equal((await post(cy, '/account/delete', { confirmHandle: cy.handle })).status, 200);
  const p = await w.db.prepare('select display_name, deleted_at from profiles where id = ?1').bind(cy.id).first();
  assert.equal(p.display_name, 'Deleted member');
  assert.ok(p.deleted_at);
  assert.deepEqual((await rowsOf(cy.id)).map((x) => [x.policy, x.policy_version]), [['terms', '0.1']]);
  assert.equal((await get(cy, '/legal/acceptances')).status, 401, 'their sign-in has ended');
  assert.equal((await get(admin, `/legal/acceptances?member=${cy.id}`)).body.length, 1);
});

test('file 74: a profile row deleted outright leaves its acceptances with profile_id empty', async () => {
  const dee = await person(w, { name: 'Dee Departs' });
  assert.equal((await accept(dee, { policy: 'terms', policy_version: '0.3' })).status, 200);
  await w.db.prepare('delete from sessions where profile_id = ?1').bind(dee.id).run();
  await w.db.prepare('delete from profiles where id = ?1').bind(dee.id).run();
  const left = await w.db.prepare("select profile_id, policy from policy_acceptances where policy_version = '0.3'").all();
  assert.deepEqual(left.results, [{ profile_id: null, policy: 'terms' }]);
  // Once emptied, it can't be changed or removed either.
  await assert.rejects(w.db.prepare("update policy_acceptances set policy = 'privacy' where policy_version = '0.3'").run(), /permission denied/);
  await assert.rejects(w.db.prepare("delete from policy_acceptances where policy_version = '0.3'").run(), /permission denied/);
});

test('the data move carries staging\'s acceptances, ids, times and emptied profile_ids included', async () => {
  const table = schema.tables.find((t) => t.name === 'policy_acceptances');
  assert.ok(tablesToMove().includes(table));
  const order = loadOrder().map((t) => t.name);
  assert.ok(order.indexOf('profiles') < order.indexOf('policy_acceptances'));
  const m = await startWorker();
  try {
    const pid = '33333333-3333-4333-8333-333333333333';
    const profiles = [translateRow(schema.tables.find((t) => t.name === 'profiles'), { id: pid, handle: 'moved', display_name: 'Moved', created_at: '2026-11-20T10:00:00+00:00', platform_role: 'member' }, { emails: new Map() })];
    const rows = [
      { id: 7, profile_id: pid, policy: 'terms', policy_version: '0.1', accepted_at: '2026-11-20T11:41:37.703732+00:00', source: 'join_google', recorded_at: '2026-11-20T11:42:00+00:00' },
      { id: 9, profile_id: null, policy: 'privacy', policy_version: '0.1', accepted_at: '2026-11-20T12:00:00+00:00', source: 'join', recorded_at: '2026-11-20T12:00:01+00:00' },
    ].map((r) => translateRow(table, r, { emails: new Map() }));
    for (const f of buildFiles(loadOrder(), new Map([['profiles', profiles], ['policy_acceptances', rows]]))) {
      await m.db.batch(f.split('\n').filter((l) => l.trim()).map((s) => m.db.prepare(s)));
    }
    const got = (await m.db.prepare('select * from policy_acceptances order by id').all()).results;
    assert.deepEqual(got, [
      { id: 7, profile_id: pid, policy: 'terms', policy_version: '0.1', accepted_at: '2026-11-20T11:41:37.703Z', source: 'join_google', recorded_at: '2026-11-20T11:42:00.000Z' },
      { id: 9, profile_id: null, policy: 'privacy', policy_version: '0.1', accepted_at: '2026-11-20T12:00:00.000Z', source: 'join', recorded_at: '2026-11-20T12:00:01.000Z' },
    ]);
    // The next acceptance recorded on D1 carries on after the moved ids.
    await m.db.prepare("insert into policy_acceptances (profile_id, policy, policy_version, source) values (?1, 'terms', '0.2', 'join')").bind(pid).run();
    assert.equal((await m.db.prepare("select id from policy_acceptances where policy_version = '0.2'").first()).id, 10);
  } finally { await m.mf.dispose(); }
});
