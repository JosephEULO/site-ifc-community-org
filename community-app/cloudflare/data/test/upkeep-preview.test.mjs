// Audit M5 / the rehearsal: GET /upkeep/preview counts what the daily upkeep (POST /upkeep/run, runUpkeep) would remove,
// per table, without changing anything; then the real run removes those same numbers. Synthetic rows only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { retentionSweeps } from '../src/modules/operations.js';

const DAY = 86400e3;
const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
let w; let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'upk' + String(++n).padStart(4, '0') + 'u'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `upk${n}@example.test`, 'Uma Keep', 'upk' + n, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token };
}
const count = async (sql) => Number((await w.db.prepare(sql).first()).n);

let admin; let ana;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  ana = await person();
  // Old enough to go under the default settings (read notifications 90 days, all 365; sent emails 90; client errors 30)...
  for (const [read, days] of [[ago(200), 200], [null, 400], [ago(10), 10]]) {
    await w.db.prepare("insert into notifications (profile_id, kind, created_at, read_at) values (?1, 'mention', ?2, ?3)").bind(ana.id, ago(days), read).run();
  }
  await w.db.prepare("insert into email_outbox (template, profile_id, data, status, created_at) values ('lab_received', ?1, '{}', 'sent', ?2)").bind(ana.id, ago(120)).run();
  await w.db.prepare("insert into email_outbox (template, profile_id, data, status, created_at) values ('lab_received', ?1, '{}', 'queued', ?2)").bind(ana.id, ago(120)).run();
  await w.db.prepare("insert into client_errors (message, last_at) values ('x', ?1)").bind(ago(45)).run();
});
after(async () => { await w?.mf.dispose(); });

test('retentionSweeps: the run’s rules, audit lines only when audit_days is set', () => {
  const base = { notifications_read_days: 90, notifications_unread_days: 365, emails_days: 90, support_days: 365, bug_reports_days: 365,
    client_errors_days: 30, stripe_events_days: 400, audit_days: null };
  const keys = retentionSweeps(base).map((s) => s.key);
  assert.deepEqual(keys, ['notificationsRead', 'notificationsOld', 'emails', 'supportChats', 'bugReports', 'errorReports', 'stripeEvents', 'trashStubs', 'upkeepRuns']);
  assert.ok(retentionSweeps({ ...base, audit_days: 400 }).some((s) => s.key === 'auditLines'));
});

test('only the Super Admin sees the preview', async () => {
  assert.equal((await w.call('/upkeep/preview', { token: ana.token })).status, 403);
  assert.equal((await w.call('/upkeep/preview')).status, 401);
});

test('the preview counts per table and changes nothing; the run then removes the same', async () => {
  const before_ = [await count('select count(*) as n from notifications'), await count('select count(*) as n from email_outbox'), await count('select count(*) as n from client_errors')];
  const p = (await w.call('/upkeep/preview', { token: admin.token })).body;
  assert.equal(p.wouldRemove.notificationsRead, 1);
  assert.equal(p.wouldRemove.notificationsOld, 1);
  assert.equal(p.wouldRemove.emails, 1, 'only the sent one; a queued email is never swept');
  assert.equal(p.wouldRemove.errorReports, 1);
  assert.equal(p.wouldRemove.trash, 0);
  assert.equal(p.retention.emails_days, 90);
  assert.ok(p.rules.every((r) => typeof r.table === 'string' && typeof r.n === 'number'));
  for (const t of ['Uma Keep', 'example.test', ana.id]) assert.equal(JSON.stringify(p).includes(t), false, 'counts only: no names, ids or addresses');
  assert.deepEqual([await count('select count(*) as n from notifications'), await count('select count(*) as n from email_outbox'), await count('select count(*) as n from client_errors')], before_, 'nothing changed');
  assert.equal(await count('select count(*) as n from retention_runs'), 0, 'no run recorded');

  const run = (await w.call('/upkeep/run', { method: 'POST', token: admin.token, body: {} })).body;
  for (const k of ['notificationsRead', 'emails', 'errorReports', 'trash']) assert.equal(run[k], p.wouldRemove[k], k);
  // notificationsOld runs after notificationsRead, so a row both rules would take is counted once by the run.
  assert.equal(run.notificationsRead + run.notificationsOld, 2);
});
