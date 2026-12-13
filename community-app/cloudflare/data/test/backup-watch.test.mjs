// Nightly D1 backup trigger and check (DEV-OPS-006): the 07:37 UTC cron asks GitHub to run nightly-d1-backup.yml, and
// the 10-minute cron records successful runs in backup_runs and emails the Super Admin once when the last success is
// more than 26 hours old, not again until a newer success. Both need GITHUB_BACKUP_DISPATCH_TOKEN. GitHub is a stub.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { JOBS } from '../src/modules/senders.js';

const TOKEN = 'github_pat_TEST-SENTINEL';
const BASE = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' };
const calls = [];
let reply = () => [404, {}];
const outbound = async (req) => {
  const url = new URL(req.url);
  const text = await req.text();
  calls.push({ host: url.hostname, path: url.pathname + url.search, method: req.method, auth: req.headers.get('authorization'), body: text });
  if (url.hostname !== 'api.github.com') return new Response('no', { status: 404 });
  const [status, json] = reply(req.method, url.pathname + url.search);
  return new Response(status === 204 ? null : JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
};
const gh = () => calls.filter((c) => c.host === 'api.github.com');
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

let w; let bare; let admin;
async function superAdmin(on) {
  const id = crypto.randomUUID();
  const token = 'bkw' + 'q'.repeat(44);
  await on.db.batch([
    on.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'sa@example.test', 'Joseph Admin', 'bkwadmin', 'super_admin')").bind(id),
    on.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const runCron = (on, who, cron) => on.call('/senders/run', { method: 'POST', token: who.token, body: { cron } });
const job = (r, name) => r.body.jobs.find((j) => j.job === name);
const alerts = async () => (await w.db.prepare("select profile_id, data from email_outbox where template = 'health_alert' order by id").all()).results
  .map((r) => ({ to: r.profile_id, ...JSON.parse(r.data) }));
const runs = async () => (await w.db.prepare('select at, ok, note from backup_runs order by id').all()).results;
const lastSuccess = (at, id = 42) => (method, path) => (path.includes('/runs?status=success') ? [200, { workflow_runs: at ? [{ id, updated_at: at }] : [] }] : [404, {}]);

before(async () => {
  w = await startWorker({ bindings: { ...BASE, GITHUB_BACKUP_DISPATCH_TOKEN: TOKEN }, outbound });
  bare = await startWorker({ bindings: BASE, outbound });
  admin = await superAdmin(w);
});
after(async () => { await w.mf.dispose(); await bare.mf.dispose(); });
beforeEach(async () => {
  calls.length = 0;
  reply = () => [404, {}];
  await w.db.batch([w.db.prepare('delete from email_outbox'), w.db.prepare('delete from backup_runs')]);
});

test('the crons: backup-dispatch at 07:37 UTC, backup-check every 10 minutes', () => {
  assert.deepEqual(JOBS['37 7 * * *'], ['backup-dispatch']);
  assert.ok(JOBS['*/10 * * * *'].includes('backup-check'));
});

test('without GITHUB_BACKUP_DISPATCH_TOKEN both jobs do nothing (503) and GitHub is never called', async () => {
  const sa = await superAdmin(bare);
  assert.equal(job(await runCron(bare, sa, '37 7 * * *'), 'backup-dispatch').status, 503);
  assert.equal(job(await runCron(bare, sa, '*/10 * * * *'), 'backup-check').status, 503);
  assert.equal(gh().length, 0);
  assert.equal((await bare.db.prepare("select count(*) as n from email_outbox where template = 'health_alert'").first()).n, 0);
});

test('backup-dispatch asks GitHub to run nightly-d1-backup.yml on main, with the token, from the 07:37 cron', async () => {
  reply = (method, path) => (method === 'POST' && path.endsWith('/dispatches') ? [204, null] : [404, {}]);
  await (await w.mf.getWorker()).scheduled({ cron: '37 7 * * *' });
  assert.deepEqual(gh().map((c) => [c.method, c.path, c.auth, JSON.parse(c.body)]),
    [['POST', '/repos/JosephEULO/site-ifc-community-org/actions/workflows/nightly-d1-backup.yml/dispatches', `Bearer ${TOKEN}`, { ref: 'main' }]]);
  assert.equal(job(await runCron(w, admin, '37 7 * * *'), 'backup-dispatch').status, 200);
  reply = () => [403, { message: 'Resource not accessible by personal access token' }];
  const r = await runCron(w, admin, '37 7 * * *');
  assert.equal(job(r, 'backup-dispatch').status, 502, 'a refused dispatch is an error');
  assert.ok(!JSON.stringify(r.body).includes(TOKEN), 'the token is never in an answer');
});

test('a recent success is recorded once, and GitHub is not asked again for 24 hours; no alert', async () => {
  reply = lastSuccess(hoursAgo(2));
  assert.equal(job(await runCron(w, admin, '*/10 * * * *'), 'backup-check').status, 200);
  const r = await runs();
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].ok, r[0].note], [1, 'nightly-d1-backup.yml run 42']);
  calls.length = 0;
  await runCron(w, admin, '*/10 * * * *');
  assert.equal(gh().length, 0, 'last success under 24h old: GitHub not asked');
  assert.equal((await runs()).length, 1);
  assert.deepEqual(await alerts(), []);
});

test('over 26 hours: one alert to the Super Admin, no repeats; a newer success ends the spell; the next spell alerts again', async () => {
  reply = lastSuccess(hoursAgo(30), 7);
  await runCron(w, admin, '*/10 * * * *');
  let a = await alerts();
  assert.equal(a.length, 1);
  assert.equal(a[0].to, admin.id);
  assert.equal(a[0].kind, 'backup_stale');
  assert.match(a[0].alerts[0], /^The last successful nightly database backup finished at .*, more than 26 hours ago\.$/);
  for (let i = 0; i < 3; i++) await runCron(w, admin, '*/10 * * * *');
  assert.equal((await alerts()).length, 1, 'no repeats while still stale');
  assert.equal((await runs()).length, 1, 'the same run is recorded once');

  reply = lastSuccess(hoursAgo(1), 8); // the backup ran again
  await runCron(w, admin, '*/10 * * * *');
  assert.equal((await runs()).length, 2);
  assert.equal((await alerts()).length, 1, 'fresh: nothing more sent');

  // Much later: the last success (an hour ago, recorded) is pushed back 27 hours and GitHub has nothing newer.
  await w.db.prepare('update backup_runs set at = ?1 where note = ?2').bind(hoursAgo(28), 'nightly-d1-backup.yml run 8').run();
  await w.db.prepare("update email_outbox set created_at = ?1 where template = 'health_alert'").bind(hoursAgo(40)).run(); // the first spell's alert
  reply = lastSuccess(hoursAgo(28), 8);
  await runCron(w, admin, '*/10 * * * *');
  a = await alerts();
  assert.equal(a.length, 2, 'a new stale spell after a success alerts once more');
});

test('no success ever, and GitHub refusing the token: one alert that says so', async () => {
  reply = () => [401, { message: 'Bad credentials' }];
  await runCron(w, admin, '*/10 * * * *');
  await runCron(w, admin, '*/10 * * * *');
  const a = await alerts();
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].alerts, ['No successful nightly database backup has been recorded.',
    'GitHub could not be asked about backups (it answered 401); check the GITHUB_BACKUP_DISPATCH_TOKEN secret.']);
  assert.ok(!JSON.stringify(a).includes(TOKEN));
});

test('rows copied from the Supabase era in another date format still count', async () => {
  await w.db.prepare("insert into backup_runs (at, ok, note) values (?1, 1, 'old')").bind(hoursAgo(3).replace('T', ' ').replace('Z', '+00:00')).run();
  await runCron(w, admin, '*/10 * * * *');
  assert.equal(gh().length, 0, 'recognised as under 24h old');
  assert.deepEqual(await alerts(), []);
});
