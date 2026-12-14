// Staging as the release test site (since 2026-12-14): the committed configs keep it apart from production, send
// nothing and trust only the staging site. The same check (scripts/release/check-staging.mjs) runs before every staging
// release step; here it also gets configs broken on purpose, one way at a time.
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWorker, splitSql } from './helpers.mjs';
import { seedSql } from '../tools/seed-reference/reference.mjs';
import { sha256Hex } from '../src/actor.js';
import assert from 'node:assert/strict';
import { stagingConfigs, stagingProblems, STAGING } from '../../../scripts/release/check-staging.mjs';
import { guardOutbound, rehearsalCodeDomain, OUTBOUND_KEYS } from '../src/outbound.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const committed = stagingConfigs();
const broken = (change) => { const c = clone(committed); change(c); return stagingProblems(c, { allowPlaceholder: true }); };

test('the committed staging configs pass (the D1 id may still be the placeholder until the owner creates it)', () => {
  assert.deepEqual(stagingProblems(committed, { allowPlaceholder: true }), []);
  const strict = stagingProblems(committed);
  assert.ok(strict.length === 0 || (strict.length === 1 && /placeholder/.test(strict[0])), strict.join('; '));
});

test('staging binds only its own Workers, D1 and bucket', () => {
  assert.equal(committed.data.name, 'ifc-data-staging');
  assert.equal(committed.media.name, 'ifc-media-staging');
  assert.deepEqual(committed.data.d1_databases.map((d) => [d.binding, d.database_name]), [['DB', STAGING.db]]);
  assert.deepEqual(committed.data.r2_buckets, [{ binding: 'MEDIA', bucket_name: 'ifc-media-staging' }]);
  assert.deepEqual(committed.media.r2_buckets, [{ binding: 'MEDIA', bucket_name: 'ifc-media-staging' }]);
  assert.deepEqual(committed.media.services, [{ binding: 'DATA', service: 'ifc-data-staging' }]);
  assert.deepEqual(committed.data.routes, [{ pattern: 'api-staging.theindiefilmcollective.org', custom_domain: true }]);
  assert.deepEqual(committed.media.routes, [{ pattern: 'media-staging.theindiefilmcollective.org', custom_domain: true }]);
});

test('staging can send nothing: the guard strips every sending credential; codes only for @staging.test', () => {
  const vars = committed.data.vars;
  assert.equal(vars.OUTBOUND, 'off');
  assert.equal(rehearsalCodeDomain(vars), 'staging.test');
  const keys = Object.fromEntries(OUTBOUND_KEYS.map((k) => [k, 'set-in-dashboard']));
  const env = guardOutbound({ ...vars, ...keys });
  for (const k of OUTBOUND_KEYS) assert.equal(env[k], undefined, `${k} never reaches staging code`);
  assert.equal(committed.data.send_email, undefined);
  assert.deepEqual(committed.data.triggers, { crons: [] });
});

test('each way of touching production or sending is refused', () => {
  const cases = [
    ['the frozen member database', (c) => { c.data.d1_databases[0].database_name = 'ifc-community-staging'; }, /ifc-community-staging/],
    ['the production database', (c) => { c.data.d1_databases.push({ binding: 'X', database_name: 'ifc-community-prod', database_id: 'x' }); }, /ifc-community-prod/],
    ['the front site database', (c) => { c.data.d1_databases.push({ binding: 'FRONT_DB', database_name: 'ifc-front-site', database_id: 'x' }); }, /ifc-front-site/],
    ['the production bucket (data)', (c) => { c.data.r2_buckets = [{ binding: 'MEDIA', bucket_name: 'ifc-media-prod' }]; }, /ifc-media-prod/],
    ['the production bucket (media)', (c) => { c.media.r2_buckets = [{ binding: 'MEDIA', bucket_name: 'ifc-media-prod' }]; }, /ifc-media-prod/],
    ['the production data Worker as the media service', (c) => { c.media.services = [{ binding: 'DATA', service: 'ifc-data-prod' }]; }, /ifc-data-prod/],
    ['the production API address', (c) => { c.data.routes = [{ pattern: 'api.theindiefilmcollective.org', custom_domain: true }]; }, /api\.theindiefilmcollective/],
    ['a production site in the origins', (c) => { c.data.vars.ALLOWED_ORIGINS += ',https://community.theindiefilmcollective.org'; }, /community\.theindiefilmcollective|ALLOWED_ORIGINS/],
    ['the media origins', (c) => { c.media.vars.APP_ORIGINS = 'https://ifc-staging.pages.dev'; }, /media APP_ORIGINS/],
    ['the guard off', (c) => { delete c.data.vars.OUTBOUND; }, /OUTBOUND/],
    ['an email binding', (c) => { c.data.send_email = [{ name: 'EMAIL' }]; }, /send_email/],
    ['a cron', (c) => { c.data.triggers = { crons: ['* * * * *'] }; }, /crons/],
    ['the write-pause on', (c) => { c.data.vars.MAINTENANCE_MODE = 'on'; }, /MAINTENANCE_MODE/],
  ];
  for (const [what, change, expect] of cases) {
    const problems = broken(change);
    assert.ok(problems.some((p) => expect.test(p)), `${what}: ${problems.join('; ') || 'no problem found'}`);
  }
});

test('the placeholder D1 id is refused unless explicitly allowed', () => {
  const c = clone(committed); c.data.d1_databases[0].database_id = '00000000-0000-0000-0000-000000000000';
  assert.ok(stagingProblems(c).some((p) => /placeholder/.test(p)));
  assert.deepEqual(stagingProblems(c, { allowPlaceholder: true }), []);
});

test('the demo database name is not mistaken for the frozen one (whole names only)', () => {
  assert.deepEqual(broken(() => {}), []);
  assert.ok(STAGING.db.startsWith('ifc-community-staging'), 'the names share a prefix, which is why the match is on whole names');
});

// ---------- the real Worker with staging's own vars, every sending key set as if added in the dashboard ----------

const calls = [];
const outbound = async (req) => { calls.push(new URL(req.url).hostname); return new Response('{"messageId":"<x@brevo>"}', { status: 201 }); };
const ALL_KEYS = Object.fromEntries(OUTBOUND_KEYS.filter((k) => !['EMAIL', 'AI'].includes(k)).map((k) => [k, `fake-${k.toLowerCase()}`]));
let w;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ...ALL_KEYS, ...committed.data.vars }, outbound });
  // The runbook's order on a fresh database: migrations (startWorker), the reference rows, then the testers.
  for (const s of splitSql(seedSql())) await w.db.prepare(s).run();
  for (const s of splitSql(readFileSync(fileURLToPath(new URL('../staging/staging-testers.sql', import.meta.url)), 'utf8'))) await w.db.prepare(s).run();
});
after(async () => { await w?.mf.dispose(); });

test('staging data: the reference rows and three @staging.test testers, one of them Super Admin; no other people', async () => {
  const people = (await w.db.prepare('select email, platform_role from profiles order by email').all()).results;
  assert.deepEqual(people, [
    { email: 'admin@staging.test', platform_role: 'super_admin' },
    { email: 'member@staging.test', platform_role: 'member' },
    { email: 'talent@staging.test', platform_role: 'member' },
  ]);
  assert.ok((await w.db.prepare('select count(*) as n from roles').first()).n > 0, 'reference rows are there');
  for (const s of splitSql(readFileSync(fileURLToPath(new URL('../staging/staging-testers.sql', import.meta.url)), 'utf8'))) await w.db.prepare(s).run();
  assert.equal((await w.db.prepare('select count(*) as n from profiles').first()).n, 3, 'loading the testers again changes nothing');
});

test('staging: a tester signs in with a code from the log; any other address gets nothing; nothing leaves', async () => {
  calls.length = 0;
  const other = await w.call('/auth/email/start', { method: 'POST', body: { email: 'someone@example.test' }, headers: { 'cf-connecting-ip': '203.0.113.20' } });
  assert.equal(other.status, 503);
  assert.equal(other.body.error, 'email_not_set_up');
  const tester = await w.call('/auth/email/start', { method: 'POST', body: { email: 'admin@staging.test' }, headers: { 'cf-connecting-ip': '203.0.113.21' } });
  assert.equal(tester.body.result, 'sent');
  assert.equal((await w.db.prepare("select count(*) as n from email_codes where email = 'admin@staging.test'").first()).n, 1);
  assert.deepEqual(calls, [], 'no outside call at all');
});

test('staging: every sender job, run by hand by the staging Super Admin, sends nothing', async () => {
  const token = 'stg' + 'q'.repeat(44);
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)')
    .bind(await sha256Hex(token), '5a000000-0000-4000-8000-00000000a001', new Date(Date.now() + 86400e3).toISOString()).run();
  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('lab_received', '5a000000-0000-4000-8000-00000000a002', '{}')").run();
  calls.length = 0;
  for (const path of ['/senders/emails/run', '/senders/push/run', '/senders/newsletter/run', '/senders/daily/run']) await w.call(path, { method: 'POST', token, body: {} });
  for (const cron of ['* * * * *', '*/10 * * * *', '0 9 * * *', '37 7 * * *']) await w.call('/senders/run', { method: 'POST', token, body: { cron } });
  assert.deepEqual(calls, [], 'no outside call at all');
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where status = 'sent'").first()).n, 0);
});

test('seed-reference loads only into dev or the staging demo database, never production or the frozen staging data', () => {
  const seed = fileURLToPath(new URL('../tools/seed-reference/seed.mjs', import.meta.url));
  for (const db of ['ifc-community-prod', 'ifc-community-staging', 'ifc-front-site']) {
    const r = spawnSync(process.execPath, [seed, 'load', '--database', db, '--confirm', db], { encoding: 'utf8' });
    assert.equal(r.status, 1, db);
    assert.match(r.stderr, /only ifc-community-dev or ifc-community-staging-demo/, db);
  }
  const mismatch = spawnSync(process.execPath, [seed, 'load', '--database', 'ifc-community-staging-demo', '--confirm', 'ifc-community-dev'], { encoding: 'utf8' });
  assert.equal(mismatch.status, 1, 'the confirm must repeat the database name');
});

test('the Supabase data move loads member rows only into dev, never into any staging database', () => {
  const move = fileURLToPath(new URL('../tools/move-data/move.mjs', import.meta.url));
  for (const db of ['ifc-community-staging', 'ifc-community-staging-demo', 'ifc-community-prod', 'ifc-front-site']) {
    const r = spawnSync(process.execPath, [move, 'load-remote', '--out', 'unused', '--database', db, '--confirm', db], { encoding: 'utf8' });
    assert.equal(r.status, 1, db);
    assert.match(r.stderr, /only ifc-community-dev: staging holds demo data only/, db);
  }
});
