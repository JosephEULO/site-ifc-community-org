// DEV-PROD-001 Phase 2 (rehearsal). The rehearsal Workers run against a copy of real member data, so:
//   1. their config binds nothing of staging's or production's (no database, bucket, service, route or front-site D1),
//      has no crons and no email binding, and trusts only the rehearsal site;
//   2. OUTBOUND "off" means no email, push or AI call can ever leave, even if every key were added in the dashboard;
//   3. only a synthetic @rehearsal.test tester gets a sign-in code, and it goes to the Worker log, not an inbox.
// Everything below is synthetic; no rehearsal or member data is read.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startWorker, splitSql } from './helpers.mjs';
import { parseJsonc } from './jsonc.mjs';
import { sha256Hex } from '../src/actor.js';
import { guardOutbound, outboundOff, rehearsalCodeDomain, OUTBOUND_KEYS } from '../src/outbound.js';
import { sendTransactionalEmail, providerReady } from '../src/email.js';

const read = (rel) => parseJsonc(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));
const data = read('../wrangler.jsonc');
const media = read('../../media/wrangler.jsonc');
const R = data.env.rehearsal;
const M = media.env.rehearsal;
const SITE = 'https://ifc-web-rehearsal.josepheulo72.workers.dev';
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

// Every real (non-rehearsal) database, bucket and Worker name in the repo's configs.
const realDbIds = [data, ...Object.entries(data.env).filter(([k]) => k !== 'rehearsal').map(([, e]) => e)]
  .flatMap((e) => (e.d1_databases ?? []).map((d) => d.database_id));
const realNames = ['ifc-community-staging', 'ifc-community-prod', 'ifc-community-dev', 'ifc-front-site', 'ifc-media-staging', 'ifc-media-prod',
  'ifc-media-dev', 'ifc-data-staging', 'ifc-data-prod', 'ifc-data-dev'];

test('data rehearsal: its own Worker, D1, bucket and presence; workers.dev only; no crons', () => {
  assert.equal(R.name, 'ifc-data-rehearsal');
  assert.equal(R.workers_dev, true);
  assert.deepEqual(R.routes, []);
  assert.deepEqual(R.triggers, { crons: [] });
  assert.deepEqual(R.d1_databases.map((d) => [d.binding, d.database_name]), [['DB', 'ifc-community-rehearsal']]);
  assert.ok(!realDbIds.includes(R.d1_databases[0].database_id), 'not the id of any real database');
  assert.deepEqual(R.r2_buckets, [{ binding: 'MEDIA', bucket_name: 'ifc-media-rehearsal' }]);
});

test('data rehearsal: binds nothing of staging or production, and nothing that sends', () => {
  const text = JSON.stringify(R);
  for (const name of realNames) assert.ok(!text.includes(`"${name}"`), `${name} is not bound`);
  for (const id of realDbIds) assert.ok(!text.includes(id), `database ${id} is not bound`);
  assert.ok(!R.d1_databases.some((d) => d.binding === 'FRONT_DB'), 'no FRONT_DB');
  for (const k of ['send_email', 'services', 'ai', 'queues', 'kv_namespaces', 'hyperdrive', 'analytics_engine_datasets']) {
    assert.equal(R[k], undefined, `no ${k} binding`);
  }
});

test('data rehearsal vars: send nothing, write freely, trust only the rehearsal site, own passkeys', () => {
  const v = R.vars;
  assert.equal(v.OUTBOUND, 'off');
  assert.equal(v.MAINTENANCE_MODE, 'off');
  assert.equal(v.DAILY_UPKEEP, 'off');
  assert.equal(v.EMAIL_FALLBACK, '');
  assert.equal(v.SIGNIN_TEST_PAGE, 'off');
  assert.equal(v.REHEARSAL_SIGNIN_CODE_DOMAIN, 'rehearsal.test');
  for (const k of OUTBOUND_KEYS) assert.equal(v[k], undefined, `${k} is not set in the config`);
  assert.deepEqual(list(v.ALLOWED_ORIGINS), [SITE]);
  assert.deepEqual(list(v.APP_ORIGIN), [SITE]);
  assert.equal(v.PASSKEY_RP_ID, 'ifc-web-rehearsal.josepheulo72.workers.dev');
  assert.deepEqual(list(v.PASSKEY_ORIGINS), [SITE]);
  for (const k of ['PUBLIC_URL', 'AUTH_CALLBACK_URL', 'FACEBOOK_CALLBACK_URL', 'APPLE_CALLBACK_URL']) {
    assert.match(v[k], /^https:\/\/ifc-data-rehearsal\.[a-z0-9-]+\.workers\.dev(\/|$)/, k);
  }
  assert.ok(!JSON.stringify(v).includes('theindiefilmcollective.org'), 'no real host anywhere in the rehearsal vars');
});

test('media rehearsal: its own bucket, the rehearsal data Worker, the rehearsal site only', () => {
  assert.equal(M.name, 'ifc-media-rehearsal');
  assert.equal(M.workers_dev, true);
  assert.deepEqual(M.routes, []);
  assert.deepEqual(M.r2_buckets, [{ binding: 'MEDIA', bucket_name: 'ifc-media-rehearsal' }]);
  assert.deepEqual(M.services, [{ binding: 'DATA', service: 'ifc-data-rehearsal' }]);
  assert.deepEqual(list(M.vars.APP_ORIGINS), [SITE]);
  assert.equal(M.vars.MEDIA_AUTH, 'data');
  const text = JSON.stringify(M);
  for (const name of realNames) assert.ok(!text.includes(`"${name}"`), `${name} is not bound`);
  assert.ok(!text.includes('supabase'), 'no Supabase settings');
});

test('production never turns the guard or the code log on; staging (the test site since 2026-12-14) always does', () => {
  assert.equal(data.env.production.vars.OUTBOUND, undefined, 'production');
  assert.equal(data.env.production.vars.REHEARSAL_SIGNIN_CODE_DOMAIN, undefined, 'production');
  assert.equal(data.env.staging.vars.OUTBOUND, 'off', 'staging sends nothing (test/staging-config.test.mjs)');
  assert.equal(data.env.staging.vars.REHEARSAL_SIGNIN_CODE_DOMAIN, 'staging.test');
  assert.equal(data.vars.OUTBOUND, undefined, 'dev');
});

// The guard ---------------------------------------------------------------------------------------------------------

const ALL_KEYS = Object.fromEntries(OUTBOUND_KEYS.filter((k) => !['EMAIL', 'AI'].includes(k)).map((k) => [k, `fake-${k.toLowerCase()}`]));
ALL_KEYS.BREVO_SENDER_EMAIL = 'support@example.test';

test('guardOutbound: OUTBOUND off strips every sending credential; otherwise the env is untouched', () => {
  const emailBinding = { send: async () => { throw new Error('must not be called'); } };
  const env = { ...ALL_KEYS, EMAIL: emailBinding, AI: { run: () => {} }, DB: {}, AUTH_SECRET: 's', GOOGLE_CLIENT_SECRET: 'g', OUTBOUND: 'off' };
  const g = guardOutbound(env);
  for (const k of OUTBOUND_KEYS) assert.equal(g[k], undefined, k);
  assert.equal(g.DB, env.DB);
  assert.equal(g.AUTH_SECRET, 's', 'sign-in still works');
  assert.equal(g.GOOGLE_CLIENT_SECRET, 'g');
  for (const p of ['brevo', 'resend', 'cloudflare']) assert.equal(providerReady(g, p), false, p);
  const live = { ...env, OUTBOUND: undefined };
  assert.equal(guardOutbound(live), live);
  assert.equal(outboundOff({ OUTBOUND: ' OFF ' }), true);
  assert.equal(outboundOff({}), false);
});

test('rehearsalCodeDomain: only with OUTBOUND off and a plain domain', () => {
  assert.equal(rehearsalCodeDomain({ OUTBOUND: 'off', REHEARSAL_SIGNIN_CODE_DOMAIN: 'Rehearsal.Test' }), 'rehearsal.test');
  assert.equal(rehearsalCodeDomain({ REHEARSAL_SIGNIN_CODE_DOMAIN: 'rehearsal.test' }), null, 'never without the guard');
  assert.equal(rehearsalCodeDomain({ OUTBOUND: 'off', REHEARSAL_SIGNIN_CODE_DOMAIN: '' }), null);
  assert.equal(rehearsalCodeDomain({ OUTBOUND: 'off', REHEARSAL_SIGNIN_CODE_DOMAIN: '*' }), null);
});

test('a transactional email under the guard is "not configured" and calls no one', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { calls.push(a); return new Response('{}', { status: 201 }); };
  try {
    const env = guardOutbound({ ...ALL_KEYS, EMAIL: { send: async () => { calls.push('EMAIL'); } }, OUTBOUND: 'off', EMAIL_FALLBACK: 'resend,cloudflare' });
    const r = await sendTransactionalEmail(env, { kind: 'test', to: { email: 'someone@example.test' }, subject: 's', text: 't', html: '<p>t</p>' });
    assert.equal(r.outcome, 'not_configured');
    assert.deepEqual(calls, []);
  } finally { globalThis.fetch = realFetch; }
});

// The whole Worker, with every key present (as if added in the dashboard) ----------------------------------------------

const calls = [];
const outbound = async (req) => { calls.push(new URL(req.url).hostname); return new Response('{"messageId":"<x@brevo>"}', { status: 201 }); };
let w; let ctl; let admin; let n = 0;
async function person(on, { role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'reh' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await on.db.batch([
    on.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `reh${n}@example.test`, 'Rae Hearsal', 'reh' + n, role, 'community', ''),
    on.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, email: `reh${n}@example.test` };
}
const BASE = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ...ALL_KEYS, BREVO_SENDER_NAME: 'IFC' };

before(async () => {
  w = await startWorker({ bindings: { ...BASE, ...R.vars }, outbound });
  ctl = await startWorker({ bindings: BASE, outbound }); // the same keys without the guard: proves sends are visible here
  admin = await person(w, { role: 'super_admin' });
});
after(async () => { await w?.mf.dispose(); await ctl?.mf.dispose(); });

test('control: without the guard, a sign-in code does reach Brevo (so the checks below would see a send)', async () => {
  const m = await person(ctl);
  calls.length = 0;
  const r = await ctl.call('/auth/email/start', { method: 'POST', body: { email: m.email }, headers: { 'cf-connecting-ip': '203.0.113.9' } });
  assert.equal(r.body.result, 'sent');
  assert.ok(calls.includes('api.brevo.com'));
});

test('rehearsal: a member’s address gets no code and nothing leaves; a @rehearsal.test tester’s code goes to the log', async () => {
  const m = await person(w);
  calls.length = 0;
  const real = await w.call('/auth/email/start', { method: 'POST', body: { email: m.email }, headers: { 'cf-connecting-ip': '203.0.113.10' } });
  assert.equal(real.status, 503);
  assert.equal(real.body.error, 'email_not_set_up');
  const tester = await w.call('/auth/email/start', { method: 'POST', body: { email: 'tester1@rehearsal.test' }, headers: { 'cf-connecting-ip': '203.0.113.11' } });
  assert.equal(tester.body.result, 'sent');
  assert.deepEqual(calls, [], 'no outside call at all');
  // Miniflare runs the Worker in its own process, so the log line is checked in the unit test below; here, the code exists.
  assert.equal((await w.db.prepare("select count(*) as n from email_codes where email = 'tester1@rehearsal.test'").first()).n, 1);
});

test('rehearsal: every sender job, run by hand, sends nothing and leaves the queues as they were', async () => {
  const m = await person(w);
  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('lab_received', ?1, '{}')").bind(m.id).run();
  await w.db.prepare("insert into push_outbox (profile_id, heading, body) values (?1, 'Indie Film Collective', 'Hello')").bind(m.id).run();
  for (const id of ['push_notifications', 'newsletter']) await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(id).run();
  calls.length = 0;
  const post = (path, body = {}) => w.call(path, { method: 'POST', token: admin.token, body });
  for (const path of ['/senders/emails/run', '/senders/push/run', '/senders/newsletter/run', '/senders/daily/run']) await post(path);
  for (const cron of ['* * * * *', '*/10 * * * *', '0 9 * * *']) await post('/senders/run', { cron });
  assert.deepEqual(calls, [], 'no outside call at all');
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where status = 'sent'").first()).n, 0);
  assert.equal((await w.db.prepare("select count(*) as n from push_outbox where status = 'sent'").first()).n, 0);
});

test('sendCodeEmail logs a synthetic tester’s code under the guard, and only then', async () => {
  const { sendCodeEmail } = await import('../src/auth/accounts.js');
  const logs = [];
  const log = console.log;
  console.log = (...a) => { logs.push(a.join(' ')); };
  try {
    await sendCodeEmail(guardOutbound({ OUTBOUND: 'off', REHEARSAL_SIGNIN_CODE_DOMAIN: 'rehearsal.test' }), 'Tester2@Rehearsal.Test', '123456');
    await assert.rejects(() => sendCodeEmail(guardOutbound({ OUTBOUND: 'off', REHEARSAL_SIGNIN_CODE_DOMAIN: 'rehearsal.test' }), 'someone@example.test', '654321'),
      (e) => e.code === 'email_not_set_up');
    // Without the guard the domain setting does nothing: no key, so not set up, and nothing logged.
    await assert.rejects(() => sendCodeEmail({ REHEARSAL_SIGNIN_CODE_DOMAIN: 'rehearsal.test' }, 'tester3@rehearsal.test', '111111'),
      (e) => e.code === 'email_not_set_up');
  } finally { console.log = log; }
  const codeLines = logs.filter((l) => l.startsWith('rehearsal-sign-in-code'));
  assert.deepEqual(codeLines, ['rehearsal-sign-in-code {"email":"tester2@rehearsal.test","code":"123456"}']);
});

// The site Worker and the two workflows ---------------------------------------------------------------------------------

const web = read('../../web-rehearsal/wrangler.jsonc');
const workflow = (name) => readFileSync(fileURLToPath(new URL(`../../../../.github/workflows/${name}`, import.meta.url)), 'utf8')
  .split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('web-rehearsal: an assets-only Worker serving the built app, with nothing bound', () => {
  assert.equal(web.name, 'ifc-web-rehearsal');
  assert.equal(web.workers_dev, true);
  assert.deepEqual(web.routes, []);
  assert.deepEqual(web.assets, { directory: '../../dist', not_found_handling: 'single-page-application' });
  const allowed = new Set(['name', 'compatibility_date', 'workers_dev', 'routes', 'assets']);
  assert.deepEqual(Object.keys(web).filter((k) => !allowed.has(k)), [], 'no script, bindings, vars, crons or env blocks');
  assert.equal(new URL(SITE).hostname, `${web.name}.josepheulo72.workers.dev`, 'the site the data and media Workers trust is this Worker');
});

test('deploy-rehearsal.yml: manual only, the three rehearsal Workers only, and never migrates, imports or runs SQL', () => {
  const code = workflow('deploy-rehearsal.yml');
  assert.match(code, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(code, /^\s+(push|pull_request|schedule|workflow_run):/m);
  assert.match(code, /environment: staging/);
  assert.match(code, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  const deploys = code.split('\n').filter((l) => /\$WRANGLER (deploy|secret|pages)/.test(l));
  assert.ok(deploys.length >= 6);
  for (const l of deploys) {
    if (/--config /.test(l)) assert.match(l, /\$WRANGLER deploy --config cloudflare\/web-rehearsal\/wrangler\.jsonc$/, l);
    else assert.match(l, /--env rehearsal\b/, l);
  }
  assert.ok(deploys.some((l) => /--config cloudflare\/web-rehearsal\/wrangler\.jsonc/.test(l)), 'deploys the site Worker');
  for (const bad of [/pages deploy/, /migrations apply/, /d1 execute/, /d1 import/, /d1 export/, /r2 object/, /--env (staging|production|dev)\b/,
    /ifc-community-(staging|prod)\b/, /ifc-(data|media)-(staging|prod|dev)\b/]) {
    assert.doesNotMatch(code, bad, String(bad));
  }
  assert.match(code, /VITE_DATA_URL: \$\{\{ env\.DATA_URL \}\}/);
  assert.match(code, /DATA_URL: https:\/\/ifc-data-rehearsal\./);
  assert.match(code, /MEDIA_URL: https:\/\/ifc-media-rehearsal\./);
  assert.ok(code.includes(`SITE_URL: ${SITE}`));
});

test('prepare-d1-rehearsal.yml: manual, the D1 token, the fixed script; the target is never an input', () => {
  const code = workflow('prepare-d1-rehearsal.yml');
  assert.match(code, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(code, /^\s+(push|pull_request|schedule|workflow_run):/m);
  assert.match(code, /environment: staging/);
  assert.match(code, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_D1_BACKUP_TOKEN \}\}/);
  assert.match(code, /bash community-app\/scripts\/backup\/d1-prepare-rehearsal\.test\.sh/);
  assert.match(code, /bash community-app\/scripts\/backup\/d1-prepare-rehearsal\.sh/);
  assert.doesNotMatch(code, /inputs\.[a-z_]+ *\}\}[^\n]*(wrangler|TARGET|DB)/i, 'no input reaches a wrangler call or the target');
  assert.doesNotMatch(code, /migrations apply|d1 import|d1 export|--env (staging|production)/);
  const script = readFileSync(fileURLToPath(new URL('../../../scripts/backup/d1-prepare-rehearsal.sh', import.meta.url)), 'utf8');
  assert.match(script, /^readonly TARGET=ifc-community-rehearsal$/m);
  assert.equal((script.match(/ifc-community-(staging|prod)\b/g) ?? []).length, 0);
});

test('check-rehearsal.yml: manual, read-only unless run_upkeep is ticked, and only the hard-coded rehearsal hosts', async () => {
  const code = workflow('check-rehearsal.yml');
  assert.match(code, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(code, /^\s+(push|pull_request|schedule|workflow_run):/m);
  assert.match(code, /environment: staging/);
  assert.match(code, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  assert.deepEqual([...code.matchAll(/^      ([a-z_]+):\n        description:/gm)].map((m) => m[1]), ['run_upkeep'], 'run_upkeep is the only input');
  assert.match(code, /run_upkeep:\n(?:        .*\n)*?        default: false\n/);
  assert.match(code, /node --test community-app\/scripts\/rehearsal\/check-rehearsal\.test\.mjs/);
  assert.match(code, /node community-app\/scripts\/rehearsal\/check-rehearsal\.mjs/);
  assert.doesNotMatch(code, /wrangler (deploy|d1|r2|secret)|--env (staging|production)/);

  const scriptUrl = new URL('../../../scripts/rehearsal/check-rehearsal.mjs', import.meta.url);
  const { HOSTS, DATA_WORKER } = await import(scriptUrl.href);
  assert.deepEqual(HOSTS, {
    data: 'https://ifc-data-rehearsal.josepheulo72.workers.dev',
    media: 'https://ifc-media-rehearsal.josepheulo72.workers.dev',
    web: SITE,
  });
  assert.equal(DATA_WORKER, 'ifc-data-rehearsal');
  const script = readFileSync(fileURLToPath(scriptUrl), 'utf8');
  // Every URL literal is a rehearsal host (the forbidden-host pattern is a regex, not a URL it calls).
  const urls = [...script.matchAll(/'(https?:\/\/[^'\s]+)'/g)].map((m) => m[1]);
  assert.ok(urls.length >= 3);
  for (const u of urls) assert.match(u, /^https:\/\/ifc-(data|media|web)-rehearsal\.josepheulo72\.workers\.dev$/, u);
  // The only writes: sign-in, sign-out, and /upkeep/run behind RUN_UPKEEP.
  const posts = [...script.matchAll(/'(\/[a-z/-]+)', \{ method: 'POST'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(posts)].sort(), ['/auth/email/start', '/auth/email/verify', '/auth/sign-out', '/upkeep/run']);
  assert.match(script, /String\(env\.RUN_UPKEEP\) === 'true'/);
});

// The two SQL files the coordinator runs on the copy -------------------------------------------------------------------

const sqlFile = (name) => splitSql(readFileSync(fileURLToPath(new URL(`../rehearsal/${name}`, import.meta.url)), 'utf8'));

test('neutralize-outboxes.sql: nothing stays queued to go out, sent history is kept, sign-in material is cleared', async () => {
  const m = await person(w);
  const issue = (await w.db.prepare("insert into newsletter_issues (subject, body, status) values ('S', 'B', 'sending') returning id").first()).id;
  await w.db.batch([
    w.db.prepare("insert into email_outbox (template, profile_id, data, status) values ('lab_received', ?1, '{}', 'queued'), ('lab_received', ?1, '{}', 'sent')").bind(m.id),
    w.db.prepare("insert into push_outbox (profile_id, heading, body, status) values (?1, 'H', 'B', 'queued'), (?1, 'H', 'B', 'sending')").bind(m.id),
    w.db.prepare("insert into newsletter_deliveries (issue_id, profile_id, status) values (?1, ?2, 'queued'), (?1, ?2, 'sent')").bind(issue, m.id),
  ]);
  const guide = (await w.db.prepare("insert into guides (profile_id) values (?1) returning id").bind(m.id).first()).id;
  await w.db.prepare("insert into guide_jobs (guide_id, kind, status, dedupe_key) values (?1, 'welcome', 'queued', 'reh-1'), (?1, 'welcome', 'done', 'reh-2')").bind(guide).run();
  for (const s of sqlFile('neutralize-outboxes.sql')) await w.db.prepare(s).run();
  const n = async (sql) => Number((await w.db.prepare(sql).first()).n);
  assert.equal(await n("select count(*) as n from email_outbox where status not in ('sent', 'cancelled', 'failed')"), 0);
  assert.equal(await n("select count(*) as n from push_outbox where status in ('queued', 'sending')"), 0);
  assert.equal(await n("select count(*) as n from newsletter_deliveries where status in ('queued', 'sending')"), 0);
  assert.equal(await n("select count(*) as n from newsletter_issues where status = 'sending'"), 0);
  assert.equal(await n("select count(*) as n from guide_jobs where status in ('queued', 'working')"), 0);
  assert.equal(await n("select count(*) as n from email_outbox where status = 'sent'"), 1, 'sent history kept');
  assert.equal(await n("select count(*) as n from guide_jobs where status = 'done'"), 1);
  assert.equal(await n('select count(*) as n from sessions'), 0);
});

test('synthetic-testers.sql: three @rehearsal.test testers (one Super Admin); a tester can ask for a code; safe to re-run', async () => {
  for (let i = 0; i < 2; i++) for (const s of sqlFile('synthetic-testers.sql')) await w.db.prepare(s).run();
  const rows = (await w.db.prepare("select email, platform_role from profiles where email like '%@rehearsal.test' order by email").all()).results;
  assert.deepEqual(rows.map((r) => [r.email, r.platform_role]), [['admin@rehearsal.test', 'super_admin'], ['member@rehearsal.test', 'member'], ['talent@rehearsal.test', 'member']]);
  calls.length = 0;
  const r = await w.call('/auth/email/start', { method: 'POST', body: { email: 'admin@rehearsal.test' }, headers: { 'cf-connecting-ip': '203.0.113.12' } });
  assert.equal(r.body.result, 'sent');
  assert.deepEqual(calls, []);
});
