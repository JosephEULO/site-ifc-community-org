// DEV-PROD-001 Phase 0 step 4: the maintenance write-pause. With MAINTENANCE_MODE=on every route that changes data
// (every non-GET route except a few read-only POSTs, plus the GET sign-in routes that store state) answers 503
// read_only_maintenance, reads keep working, sessions are not extended, and the Cron Triggers run nothing.
// With the variable off or unset, nothing changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { router } from '../src/index.js';
import { routeWrites, maintenanceOn, MAINTENANCE_CODE } from '../src/maintenance.js';

const BASE = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
  AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback', APP_ORIGIN: 'https://ifc-staging.pages.dev', BREVO_API_KEY: 'brevo-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective', PUBLIC_URL: 'https://api-staging.example.test' };
const brevoSent = [];
const outbound = (req) => {
  if (new URL(req.url).hostname === 'api.brevo.com') { brevoSent.push(req.url); return Response.json({ messageId: '<m1@brevo>' }, { status: 201 }); }
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
};

let paused; let open;
let n = 0;
async function person(on, { role = 'member', daysLeft = 1 } = {}) {
  const id = crypto.randomUUID();
  const token = 'mnt' + String(++n).padStart(4, '0') + 'd'.repeat(40);
  await on.db.batch([
    on.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `mnt${n}@example.test`, 'Mo Test', 'mnt' + n, role, 'community', ''),
    on.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + daysLeft * 86400e3).toISOString()),
  ]);
  return { id, token };
}
const queueEmail = async (on, profileId) => (await on.db.prepare("insert into email_outbox (template, profile_id, data) values ('lab_received', ?1, ?2) returning id")
  .bind(profileId, JSON.stringify({ firstName: 'Mo' })).first()).id;
const outboxStatus = async (on, id) => (await on.db.prepare('select status from email_outbox where id = ?1').bind(id).first()).status;
const pathOf = (p) => p.replace(/:[a-z_]+/g, 'x');

before(async () => {
  paused = await startWorker({ bindings: { ...BASE, MAINTENANCE_MODE: 'on' }, outbound });
  open = await startWorker({ bindings: { ...BASE }, outbound });
});
after(async () => { await paused?.mf.dispose(); await open?.mf.dispose(); });

test('the flag: only "on" (any case, trimmed) pauses', () => {
  assert.equal(maintenanceOn({ MAINTENANCE_MODE: 'on' }), true);
  assert.equal(maintenanceOn({ MAINTENANCE_MODE: ' ON ' }), true);
  for (const v of [undefined, '', 'off', 'true', '1']) assert.equal(maintenanceOn({ MAINTENANCE_MODE: v }), false, String(v));
  assert.equal(maintenanceOn({}), false);
});

test('every write route is refused with 503 read_only_maintenance, and nothing is written', async () => {
  const admin = await person(paused, { role: 'super_admin' });
  const before = await paused.db.prepare('select (select count(*) from oauth_states) o, (select count(*) from email_outbox) e, (select count(*) from posts) p').first();
  const writes = router.routes.filter((r) => routeWrites(r.method, r.path));
  assert.ok(writes.length > 100, `found ${writes.length} write routes`);
  for (const r of writes) {
    const res = await paused.call(pathOf(r.path), { method: r.method, token: admin.token, body: r.method === 'GET' ? undefined : {} });
    assert.equal(res.status, 503, `${r.method} ${r.path}`);
    assert.equal(res.body.error, MAINTENANCE_CODE, `${r.method} ${r.path}`);
    assert.match(res.body.errors[0], /read-only/);
    assert.equal(res.headers.get('Retry-After'), '900');
  }
  // Sign-in and code-sending are refused too, signed in or not.
  for (const [method, path] of [['POST', '/auth/email/start'], ['POST', '/auth/email/verify'], ['GET', '/auth/google/start'], ['GET', '/auth/google/callback'],
    ['GET', '/auth/facebook/start'], ['POST', '/auth/exchange'], ['POST', '/auth/sign-out'], ['POST', '/media/can-upload'], ['POST', '/translate']]) {
    const res = await paused.call(path, { method, body: method === 'POST' ? { email: 'new@example.test' } : undefined });
    assert.equal(res.status, 503, `${method} ${path}`);
  }
  const afterRows = await paused.db.prepare('select (select count(*) from oauth_states) o, (select count(*) from email_outbox) e, (select count(*) from posts) p').first();
  assert.deepEqual(afterRows, before, 'no OAuth state, email or post was written');
});

test('reads keep working: GET routes, the read-only POSTs, CORS preflight and the status endpoint', async () => {
  const me = await person(paused);
  const r = await paused.call('/me', { token: me.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.me.id, me.id);
  assert.equal((await paused.call('/health')).status, 200);
  assert.equal((await paused.call('/resources')).status === 503, false);
  for (const path of ['/members/by-ids', '/media/can-read', '/talent/find', '/members/find']) {
    const res = await paused.call(path, { method: 'POST', token: me.token, body: {} });
    assert.notEqual(res.body?.error, MAINTENANCE_CODE, path);
  }
  const pre = await paused.call('/posts', { method: 'OPTIONS', headers: { Origin: 'https://ifc-staging.pages.dev' } });
  assert.equal(pre.status, 204);
  const status = await paused.call('/maintenance', { headers: { Origin: 'https://ifc-staging.pages.dev' } });
  assert.equal(status.status, 200);
  assert.equal(status.body.read_only, true);
  assert.match(status.body.message, /read-only/);
  assert.equal(status.headers.get('Access-Control-Allow-Origin'), 'https://ifc-staging.pages.dev');
});

test('a session near its end is not extended while paused', async () => {
  const me = await person(paused, { daysLeft: 1 });
  const hash = await sha256Hex(me.token);
  const was = (await paused.db.prepare('select expires_at from sessions where token_hash = ?1').bind(hash).first()).expires_at;
  assert.equal((await paused.call('/me', { token: me.token })).status, 200);
  assert.equal((await paused.db.prepare('select expires_at from sessions where token_hash = ?1').bind(hash).first()).expires_at, was);
});

test('scheduled(): every cron skips all jobs while paused', async () => {
  const me = await person(paused);
  const id = await queueEmail(paused, me.id);
  await paused.db.prepare('delete from retention_runs').run();
  const worker = await paused.mf.getWorker();
  const sentBefore = brevoSent.length;
  for (const cron of ['* * * * *', '*/10 * * * *', '0 9 * * *', '37 7 * * *']) await worker.scheduled({ cron });
  assert.equal(await outboxStatus(paused, id), 'queued', 'the email waits');
  assert.equal(brevoSent.length, sentBefore, 'nothing was sent');
  assert.equal(await paused.db.prepare('select 1 from retention_runs').first(), null);
});

test('flag off: writes, sign-in, session extension and the crons behave as before', async () => {
  const me = await person(open, { daysLeft: 1 });
  const status = await open.call('/maintenance');
  assert.deepEqual(status.body, { read_only: false });
  // A write route answers as it always did (here: its own validation), never with the pause.
  const w = await open.call('/auth/email/start', { method: 'POST', body: {} });
  assert.notEqual(w.status, 503);
  assert.notEqual(w.body?.error, MAINTENANCE_CODE);
  const g = await open.call('/auth/google/start?redirect_to=' + encodeURIComponent('https://ifc-staging.pages.dev/'));
  assert.equal(g.status, 302, 'Google sign-in starts');
  assert.ok(await open.db.prepare('select 1 from oauth_states').first(), 'and stores its state');
  // The rolling session is extended.
  const hash = await sha256Hex(me.token);
  const was = (await open.db.prepare('select expires_at from sessions where token_hash = ?1').bind(hash).first()).expires_at;
  await open.call('/me', { token: me.token });
  assert.ok((await open.db.prepare('select expires_at from sessions where token_hash = ?1').bind(hash).first()).expires_at > was);
  // No route answers with the pause code.
  for (const r of router.routes.filter((x) => x.method !== 'GET').slice(0, 40)) {
    const res = await open.call(pathOf(r.path), { method: r.method, token: me.token, body: {} });
    assert.notEqual(res.body?.error, MAINTENANCE_CODE, `${r.method} ${r.path}`);
  }
  // The every-minute cron sends a queued email.
  const id = await queueEmail(open, me.id);
  await (await open.mf.getWorker()).scheduled({ cron: '* * * * *' });
  assert.equal(await outboxStatus(open, id), 'sent');
});
