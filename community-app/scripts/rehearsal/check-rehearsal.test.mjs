// Offline self-test of check-rehearsal.mjs: a loopback server stands in for the three rehearsal hosts and a fake
// `wrangler tail` streams what that server "logs". Nothing leaves the machine. Checks that the script passes on a
// healthy rehearsal, fails on each kind of fault, and never prints a token, a code, another address or member data.
// Run: node --test community-app/scripts/rehearsal/check-rehearsal.test.mjs (also part of the data Worker's npm test).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, appendFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, codesFor, bases, HOSTS } from './check-rehearsal.mjs';

const dir = mkdtempSync(join(tmpdir(), 'check-rehearsal-test-'));
const tailFile = join(dir, 'tail.log');
const fakeWrangler = join(dir, 'wrangler');
writeFileSync(tailFile, '');
// The fake tail: prints everything appended to tailFile, like `wrangler tail --format json` prints events.
writeFileSync(fakeWrangler, `#!/usr/bin/env node
const fs = require('fs'); let pos = 0;
setInterval(() => { const s = fs.readFileSync(process.env.FAKE_TAIL_FILE, 'utf8'); if (s.length > pos) { process.stdout.write(s.slice(pos)); pos = s.length; } }, 50);
`);
chmodSync(fakeWrangler, 0o755);

const SECRET = { member: 'MEMBER-DATA-SENTINEL' };
let mode = {};
let calls = [];
const issued = { tokens: [], codes: [] };
const logCode = (email, code) => appendFileSync(tailFile, JSON.stringify({ logs: [{ message: [`rehearsal-sign-in-code ${JSON.stringify({ email, code })}`], level: 'log' }] }, null, 2) + '\n');
const codes = new Map();
const sessions = new Map();

const server = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const json = body ? JSON.parse(body) : null;
  const url = new URL(req.url, 'http://x');
  const auth = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  calls.push({ method: req.method, path: url.pathname, auth });
  const send = (status, obj, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  const who = sessions.get(auth);
  const p = url.pathname;
  if (p === '/data/auth/email/start') {
    if (!json.email.endsWith('@rehearsal.test')) { if (mode.leakOutsider) logCode(json.email, '999999'); return send(503, { error: 'email_not_set_up' }); }
    const code = String(100000 + issued.codes.length); issued.codes.push(code); codes.set(json.email, code);
    if (!mode.noTail) logCode(json.email, code);
    return send(200, { result: 'sent' });
  }
  if (p === '/data/auth/email/verify') {
    if (codes.get(json.email) !== json.code) return send(400, { result: 'wrong_code' });
    const token = `TOKEN-${json.email.split('@')[0]}-${'z'.repeat(40)}`; issued.tokens.push(token);
    sessions.set(token, json.email.startsWith('admin') ? 'admin' : 'member');
    return send(200, { result: 'ok', token, isNew: false });
  }
  if (p === '/data/auth/options') return send(200, { passkeys: true, apple: false });
  if (p === '/data/auth/sign-out') return who ? send(200, { ok: true }) : send(401, { error: 'sign_in_needed' });
  if (p === '/data/me') return who ? send(200, { me: { id: 'x', display_name: SECRET.member } }) : send(401, { error: 'sign_in_needed' });
  if (p === '/data/upkeep/preview') return who === 'admin' ? send(200, { wouldRemove: { trash: 2, notificationsRead: 7 }, trashDueByKind: { post: 2 }, rules: [{ key: 'x', table: SECRET.member }] }) : send(403, {});
  if (p === '/data/upkeep/run') return who === 'admin' ? send(200, { trash: 2, notificationsRead: 7 }) : send(403, {});
  if (p === '/data/admin/audit') return who === 'admin' ? send(200, [{ summary: SECRET.member }, { summary: SECRET.member }]) : send(who ? 403 : 401, {});
  if (p === '/data/admin/email-usage') return who === 'admin' ? send(200, { providers: [] }) : send(403, {});
  if (p === '/media/') return send(200, { ok: true, service: 'ifc-media', auth: 'data' });
  if (p === '/web/' || p === '/web/sign-in') return send(200, '<!doctype html><div id="root"></div><script type="module" src="/assets/index-abc.js"></script>', 'text/html');
  if (p === '/web/assets/index-abc.js') return send(200, `const u="${mode.badBundle ? 'https://api.theindiefilmcollective.org' : HOSTS.data}";`, 'text/javascript');
  return send(404, { error: 'not_found' });
});

let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

async function run(extra = {}) {
  calls = [];
  const lines = [];
  const env = { CHECK_REHEARSAL_SELFTEST_BASE: base, WRANGLER: fakeWrangler, FAKE_TAIL_FILE: tailFile, TAIL_WARMUP_MS: '200', CODE_WAIT_MS: '1500', PATH: process.env.PATH, ...extra };
  const failed = await main(env, (l) => lines.push(l));
  return { failed, text: lines.join('\n'), lines };
}
const noLeaks = (text) => {
  for (const t of issued.tokens) assert.ok(!text.includes(t), 'no token');
  for (const c of issued.codes) assert.ok(!text.includes(c), 'no code');
  assert.ok(!text.includes(SECRET.member), 'no member data');
  assert.ok(!text.includes('example.com'), 'no other address');
};

test('codesFor reads JSON-escaped and plain tail lines', () => {
  const t = JSON.stringify({ m: 'rehearsal-sign-in-code {"email":"admin@rehearsal.test","code":"123456"}' }) + '\nrehearsal-sign-in-code {"email":"member@rehearsal.test","code":"654321"}';
  assert.deepEqual(codesFor(t, 'admin@rehearsal.test'), ['123456']);
  assert.deepEqual(codesFor(t, 'member@rehearsal.test'), ['654321']);
});

test('bases: the real rehearsal hosts, or a loopback stand-in only', () => {
  assert.deepEqual(bases({}), HOSTS);
  assert.equal(bases({ CHECK_REHEARSAL_SELFTEST_BASE: 'http://127.0.0.1:9' }).data, 'http://127.0.0.1:9/data');
  assert.throws(() => bases({ CHECK_REHEARSAL_SELFTEST_BASE: 'https://api.theindiefilmcollective.org' }));
});

test('a healthy rehearsal passes every check, prints counts only and signs both testers out', async () => {
  mode = {};
  const r = await run();
  assert.equal(r.failed, 0, r.text);
  for (const step of ['tail', 'admin code', 'admin sign-in', 'member code', 'member sign-in', 'auth options', 'upkeep preview', 'admin audit',
    'admin email usage', 'member read (/me)', 'member refused admin', 'outsider gets no code', 'outsider code not logged',
    'no token on a member route', 'site /', 'site /sign-in', 'site bundle', 'media /', 'admin sign-out', 'member sign-out']) {
    assert.ok(r.lines.some((l) => l.startsWith(`PASS ${step}`)), step);
  }
  assert.match(r.text, /auth options - passkeys=on, apple=off/);
  assert.match(r.text, /admin audit - HTTP 200, 2 rows/);
  assert.match(r.text, /wouldRemove\.notificationsRead: 7/);
  assert.match(r.text, /trashDueByKind\.post: 2/);
  assert.match(r.text, /SKIP upkeep run/);
  assert.ok(!calls.some((c) => c.path === '/data/upkeep/run'), 'no upkeep run unless asked');
  assert.equal(calls.filter((c) => c.path === '/data/auth/sign-out').length, 2);
  noLeaks(r.text);
});

test('RUN_UPKEEP=true runs the upkeep once and prints removed counts', async () => {
  mode = {};
  const r = await run({ RUN_UPKEEP: 'true' });
  assert.equal(r.failed, 0, r.text);
  assert.equal(calls.filter((c) => c.path === '/data/upkeep/run').length, 1);
  assert.match(r.text, /removed\.trash: 2/);
  noLeaks(r.text);
});

test('fails when no code reaches the tail', async () => {
  mode = { noTail: true };
  const r = await run();
  assert.ok(r.failed > 0);
  assert.match(r.text, /FAIL admin code in tail/);
  noLeaks(r.text);
});

test('fails when an outsider’s code shows up in the tail, without printing it', async () => {
  mode = { leakOutsider: true };
  const r = await run();
  assert.match(r.text, /FAIL outsider code not logged/);
  assert.ok(!r.text.includes('999999'));
  noLeaks(r.text);
});

test('fails when the bundle names a real API host', async () => {
  mode = { badBundle: true };
  const r = await run();
  assert.match(r.text, /FAIL site bundle/);
  noLeaks(r.text);
});
