// The listing archive (Joey, Nov 28, 2026: "Build it"): 90 days after a casting call or job closes (or a job is filled)
// the daily job archives it. Archived listings drop out of browsing but stay with their owner, the team and anyone who
// saved them. Only the owner or the Super Admin deletes one, which also takes it out of Saved. All behind the
// listing_archive switch, which starts off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  handle ??= 'la' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const row = (table, id) => w.db.prepare(`select status, closed_at, archived_at from ${table} where id = ?1`).bind(id).first();
const daysAgo = (d) => new Date(Date.now() - d * 86400e3).toISOString();
const call = (over = {}) => ({ title: 'Lead for a short', roleName: 'Mara', description: 'A quiet drama shot over two weekends.', paid: false, pay: '',
  shootDates: 'March', location: 'Queens', remote: false, applyBy: null, ...over });
const job = (over = {}) => ({ title: 'Gaffer for a music video', kind: 'gig', department: 'Lighting', rate: '$350/day', dates: 'April 3', location: 'Newark', remote: false,
  description: 'One day, small package, we provide the truck.', applyBy: null, ...over });
const runDaily = () => post(admin, '/senders/run', { cron: '0 9 * * *' });

let admin; let mod; let fil; let ana; let ben;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilm', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Okafor', handle: 'benokafor' });
});
after(() => w?.mf.dispose());

test('the switch starts off, and the daily job then archives nothing', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'listing_archive'").first()).enabled, 0);
  const cid = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  await post(fil, '/casting-calls/save', { call: cid, d: call({ status: 'closed' }) });
  await w.db.prepare('update casting_calls set closed_at = ?2 where id = ?1').bind(cid, daysAgo(200)).run();
  const ran = await runDaily();
  assert.deepEqual(ran.body.jobs.find((j) => j.job === 'listing-archive'), { job: 'listing-archive', status: 200 });
  assert.equal((await row('casting_calls', cid)).archived_at, null);
  assert.deepEqual((await post(fil, `/casting-calls/${cid}/delete`)).body.errors, ['Deleting listings is switched off right now.']);
});

test('closing sets closed_at once, filled keeps it, reopening clears both dates', async () => {
  const cid = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Reopened call' }) })).body;
  assert.equal((await row('casting_calls', cid)).closed_at, null);
  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Reopened call', status: 'closed' }) });
  const first = (await row('casting_calls', cid)).closed_at;
  assert.ok(first);
  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Reopened call, edited', status: 'closed' }) });
  assert.equal((await row('casting_calls', cid)).closed_at, first, 'an edit while closed keeps the date');
  await w.db.prepare('update casting_calls set archived_at = ?2 where id = ?1').bind(cid, daysAgo(1)).run();
  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Reopened call', status: 'open' }) });
  assert.deepEqual(await row('casting_calls', cid), { status: 'open', closed_at: null, archived_at: null });

  const jid = (await post(fil, '/jobs/save', { job: null, d: job() })).body;
  await post(fil, '/jobs/save', { job: jid, d: job({ status: 'filled' }) });
  const filled = (await row('jobs', jid)).closed_at;
  assert.ok(filled, 'filled counts as closed');
  await post(fil, '/jobs/save', { job: jid, d: job({ status: 'closed' }) });
  assert.equal((await row('jobs', jid)).closed_at, filled);
});

test('with the switch on, the daily job archives listings closed 90 days ago or more, and only those', async () => {
  await setModule('listing_archive', true);
  const make = async (title, status, days) => {
    const id = (await post(fil, '/casting-calls/save', { call: null, d: call({ title }) })).body;
    if (status !== 'open') await post(fil, '/casting-calls/save', { call: id, d: call({ title, status }) });
    if (days !== null) await w.db.prepare('update casting_calls set closed_at = ?2 where id = ?1').bind(id, daysAgo(days)).run();
    return id;
  };
  const old = await make('Closed long ago', 'closed', 91);
  const recent = await make('Closed recently', 'closed', 89);
  const open = await make('Still open', 'open', null);
  const jid = (await post(fil, '/jobs/save', { job: null, d: job({ title: 'Filled long ago' }) })).body;
  await post(fil, '/jobs/save', { job: jid, d: job({ title: 'Filled long ago', status: 'filled' }) });
  await w.db.prepare('update jobs set closed_at = ?2 where id = ?1').bind(jid, daysAgo(120)).run();

  assert.deepEqual((await runDaily()).body.jobs.find((j) => j.job === 'listing-archive'), { job: 'listing-archive', status: 200 });
  assert.ok((await row('casting_calls', old)).archived_at);
  assert.equal((await row('casting_calls', recent)).archived_at, null);
  assert.equal((await row('casting_calls', open)).archived_at, null);
  assert.ok((await row('jobs', jid)).archived_at);
  const stamp = (await row('casting_calls', old)).archived_at;
  await runDaily();
  assert.equal((await row('casting_calls', old)).archived_at, stamp, 'archiving again changes nothing');
});

test('an archived listing is seen by its owner, the team and whoever saved it, and by nobody else', async () => {
  const cid = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Archived call' }) })).body;
  const jid = (await post(fil, '/jobs/save', { job: null, d: job({ title: 'Archived job' }) })).body;
  assert.equal((await post(ana, '/saved-listings/toggle', { call: cid })).body, true);
  assert.equal((await post(ana, '/saved-listings/toggle', { job: jid })).body, true);
  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Archived call', status: 'closed' }) });
  await post(fil, '/jobs/save', { job: jid, d: job({ title: 'Archived job', status: 'closed' }) });
  await w.db.batch(['casting_calls', 'jobs'].map((t, i) => w.db.prepare(`update ${t} set closed_at = ?2 where id = ?1`).bind([cid, jid][i], daysAgo(100))));
  await runDaily();

  for (const who of [fil, ana, mod, admin]) {
    assert.equal((await get(who, `/casting-calls/${cid}`)).body?.id, cid, `${who.handle} sees the call`);
    assert.equal((await get(who, `/jobs/${jid}`)).body?.id, jid, `${who.handle} sees the job`);
  }
  assert.ok((await get(fil, `/casting-calls/${cid}`)).body.archived_at);
  assert.equal((await get(ben, `/casting-calls/${cid}`)).body, null);
  assert.equal((await get(ben, `/jobs/${jid}`)).body, null);
  assert.ok(!(await get(ben, '/casting-calls?closed=1')).body.some((c) => c.id === cid));
  assert.ok(!(await get(ben, '/jobs?closed=1')).body.some((j) => j.id === jid));
  assert.ok((await get(ana, '/casting-calls?closed=1')).body.some((c) => c.id === cid), 'still in the saver’s list');
  assert.ok((await get(ana, '/jobs?closed=1')).body.some((j) => j.id === jid));
  const mine = (await get(fil, '/my-postings')).body;
  assert.ok(mine.calls.some((c) => c.id === cid) && mine.jobs.some((j) => j.id === jid), 'still in the owner’s postings');

  await setModule('listing_archive', false);
  assert.equal((await get(ben, `/casting-calls/${cid}`)).body?.id, cid, 'switched off, nothing is hidden');
  assert.equal((await get(ben, `/jobs/${jid}`)).body?.id, jid);
  await setModule('listing_archive', true);
});

test('only the owner or the Super Admin deletes a listing, which takes it out of Saved with its applications', async () => {
  const cid = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Call to delete' }) })).body;
  const jid = (await post(fil, '/jobs/save', { job: null, d: job({ title: 'Job to delete' }) })).body;
  await post(ana, '/saved-listings/toggle', { call: cid });
  await post(ana, '/saved-listings/toggle', { job: jid });
  await w.db.prepare('insert into applications (casting_call_id, applicant_id, message) values (?1, ?2, ?3)').bind(cid, ben.id, 'I would love to read for this.').run();

  assert.deepEqual((await post(null, `/casting-calls/${cid}/delete`)).body.errors, ['Sign in first.']);
  assert.deepEqual((await post(ana, `/casting-calls/${cid}/delete`)).body.errors, ["That casting call isn't yours to delete."]);
  assert.deepEqual((await post(mod, `/jobs/${jid}/delete`)).body.errors, ["That job isn't yours to delete."]);
  assert.deepEqual((await post(fil, `/jobs/${crypto.randomUUID()}/delete`)).body.errors, ["That job isn't yours to delete."]);

  assert.equal((await post(fil, `/casting-calls/${cid}/delete`)).body, true);
  assert.equal(await w.db.prepare('select id from casting_calls where id = ?1').bind(cid).first(), null);
  assert.equal((await w.db.prepare('select count(*) as n from applications where casting_call_id = ?1').bind(cid).first()).n, 0);
  assert.deepEqual((await get(ana, '/saved-listings')).body.filter((s) => s.casting_call_id === cid), []);
  assert.equal((await audits('Deleted the casting call Call to delete')).length, 0, 'the owner’s own delete isn’t logged');

  assert.equal((await post(admin, `/jobs/${jid}/delete`)).body, true);
  assert.equal(await w.db.prepare('select id from jobs where id = ?1').bind(jid).first(), null);
  assert.deepEqual((await get(ana, '/saved-listings')).body.filter((s) => s.job_id === jid), []);
  const line = (await audits('Deleted the job Job to delete')).at(-1);
  assert.deepEqual([line.target_kind, line.target_id, line.action], ['job', jid, 'delete']);
});

test('an open listing whose apply-by date passed 90 days ago archives too, and a later date brings it back', async () => {
  const day = (d) => daysAgo(d).slice(0, 10);
  const cid = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Past its date' }) })).body;
  const recent = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Date passed lately' }) })).body;
  const jid = (await post(fil, '/jobs/save', { job: null, d: job({ title: 'Job past its date' }) })).body;
  await w.db.batch([
    w.db.prepare('update casting_calls set apply_by = ?2 where id = ?1').bind(cid, day(95)),
    w.db.prepare('update casting_calls set apply_by = ?2 where id = ?1').bind(recent, day(30)),
    w.db.prepare('update jobs set apply_by = ?2 where id = ?1').bind(jid, day(91)),
  ]);
  await runDaily();
  assert.ok((await row('casting_calls', cid)).archived_at, 'open, but its date passed 95 days ago');
  assert.equal((await row('casting_calls', recent)).archived_at, null, 'its date passed only 30 days ago');
  assert.ok((await row('jobs', jid)).archived_at);
  assert.equal((await get(ben, `/casting-calls/${cid}`)).body, null, 'hidden like any archived listing');

  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Past its date, edited', applyBy: day(95) }) });
  assert.ok((await row('casting_calls', cid)).archived_at, 'an edit that keeps the old date keeps it archived');
  await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Past its date', applyBy: '2099-06-30' }) });
  assert.deepEqual(await row('casting_calls', cid), { status: 'open', closed_at: null, archived_at: null });
  assert.equal((await get(ben, `/casting-calls/${cid}`)).body?.id, cid, 'a new date brings it back');
  await post(fil, '/jobs/save', { job: jid, d: job({ title: 'Job past its date', applyBy: null }) });
  assert.equal((await row('jobs', jid)).archived_at, null, 'no date at all brings it back');
});
