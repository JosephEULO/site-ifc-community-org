#!/usr/bin/env node
// check-rehearsal (DEV-PROD-001 Phase 2): functional checks of the rehearsal deployment, run by
// .github/workflows/check-rehearsal.yml. It talks only to the three rehearsal hosts below (hard-coded) and reads sign-in
// codes for the two synthetic testers from `wrangler tail ifc-data-rehearsal`.
//
// What it prints: one PASS or FAIL line per check, with statuses, counts, method names and the two synthetic addresses.
// Never a token, a code, another address, or any member data. Tokens and codes live in memory only, and are also
// registered with GitHub's ::add-mask:: in case anything echoes them. The tail's output is kept in memory, never printed.
//
// Settings (environment):
//   WRANGLER          wrangler command (the workflow points it at 4.165.0); CLOUDFLARE_API_TOKEN / _ACCOUNT_ID for it.
//   RUN_UPKEEP        "true": also POST /upkeep/run with the admin token and print what it removed per rule.
//   TAIL_WARMUP_MS    how long to let the tail connect before the first code request (default 20000).
//   CODE_WAIT_MS      how long to wait for a code to appear in the tail (default 45000).
//   CHECK_REHEARSAL_SELFTEST_BASE  self-test only (check-rehearsal.test.mjs): a loopback http://127.0.0.1:<port> that
//                     stands in for all three hosts. Anything else is refused.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const HOSTS = Object.freeze({
  data: 'https://ifc-data-rehearsal.josepheulo72.workers.dev',
  media: 'https://ifc-media-rehearsal.josepheulo72.workers.dev',
  web: 'https://ifc-web-rehearsal.josepheulo72.workers.dev',
});
export const DATA_WORKER = 'ifc-data-rehearsal';
export const TESTERS = Object.freeze({ admin: 'admin@rehearsal.test', member: 'member@rehearsal.test' });
// Not a rehearsal tester, not a real address (example.com is reserved); never printed.
const OUTSIDER = 'rehearsal-check-outsider@example.com';
const FORBIDDEN_HOSTS = /https:\/\/(api|api-staging|api-dev|media)\.theindiefilmcollective\.org|https:\/\/[a-z0-9]{20}\.supabase\.co/;

/** Where each host's requests go: the real hosts, or (self-test) one loopback server with a prefix per host. */
export function bases(env = process.env) {
  const t = env.CHECK_REHEARSAL_SELFTEST_BASE;
  if (!t) return { ...HOSTS };
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(t)) throw new Error('CHECK_REHEARSAL_SELFTEST_BASE must be http://127.0.0.1:<port>');
  return { data: `${t}/data`, media: `${t}/media`, web: `${t}/web` };
}

/** Sign-in codes for an address in the tail's text (JSON-escaped or plain), in order. */
export function codesFor(text, email) {
  const re = /rehearsal-sign-in-code \{\\?"email\\?":\\?"([^"\\]+)\\?",\\?"code\\?":\\?"(\d{6})\\?"\}/g;
  const out = [];
  for (const m of text.matchAll(re)) if (m[1] === email) out.push(m[2]);
  return out;
}
export const anyCodeLine = (text) => /rehearsal-sign-in-code/.test(text);

const mask = (secret) => { if (secret && process.env.GITHUB_ACTIONS === 'true') process.stdout.write(`::add-mask::${secret}\n`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function main(env = process.env, out = (line) => console.log(line)) {
  const B = bases(env);
  const warmup = Number(env.TAIL_WARMUP_MS ?? 20000);
  const codeWait = Number(env.CODE_WAIT_MS ?? 45000);
  let failed = 0;
  const pass = (step, detail = '') => out(`PASS ${step}${detail ? ` - ${detail}` : ''}`);
  const fail = (step, detail = '') => { failed++; out(`FAIL ${step}${detail ? ` - ${detail}` : ''}`); };
  const req = async (base, path, { method = 'GET', token, body } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json, text, type: res.headers.get('content-type') ?? '' };
    } catch (e) {
      return { status: 0, json: null, text: '', type: '', error: String(e?.name ?? 'error') };
    }
  };

  // The tail: its output stays in this buffer, never printed.
  const dir = mkdtempSync(join(tmpdir(), 'check-rehearsal-'));
  const cmd = String(env.WRANGLER ?? 'wrangler').split(/\s+/).filter(Boolean);
  let tailText = '';
  let tailExit = null;
  const tail = spawn(cmd[0], [...cmd.slice(1), 'tail', DATA_WORKER, '--format', 'json', '--search', 'rehearsal-sign-in-code'],
    { cwd: dir, env: { ...env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  tail.stdout.on('data', (d) => { tailText += d.toString(); });
  tail.stderr.on('data', () => { /* wrangler's own chatter: not printed */ });
  tail.on('exit', (code) => { tailExit = code; });
  const tokens = {};
  try {
    await sleep(warmup);
    if (tailExit !== null) fail('tail', `wrangler tail stopped (exit ${tailExit})`); else pass('tail', `connected to ${DATA_WORKER}`);

    // 1. Sign in the two testers with codes read from the tail.
    const signIn = async (who, email) => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        const seen = codesFor(tailText, email).length;
        const start = await req(B.data, '/auth/email/start', { method: 'POST', body: { email } });
        if (start.status !== 200 || start.json?.result !== 'sent') { fail(`${who} code request`, `${email}: HTTP ${start.status}`); return null; }
        let code = null;
        for (const t0 = Date.now(); Date.now() - t0 < codeWait && !code; await sleep(500)) code = codesFor(tailText, email)[seen] ?? null;
        if (!code) { if (attempt === 1) continue; fail(`${who} code in tail`, `${email}: no code within ${Math.round(codeWait / 1000)}s`); return null; }
        mask(code);
        pass(`${who} code`, `${email}: requested and read from the tail`);
        const v = await req(B.data, '/auth/email/verify', { method: 'POST', body: { email, code } });
        const token = typeof v.json?.token === 'string' ? v.json.token : null;
        mask(token);
        if (v.status === 200 && token) { pass(`${who} sign-in`, `${email}: HTTP 200, session received`); return token; }
        fail(`${who} sign-in`, `${email}: HTTP ${v.status}`); return null;
      }
      return null;
    };
    tokens.admin = await signIn('admin', TESTERS.admin);
    tokens.member = await signIn('member', TESTERS.member);

    // 2. Reads as the testers.
    const o = await req(B.data, '/auth/options');
    if (o.status === 200 && o.json && typeof o.json === 'object') pass('auth options', Object.entries(o.json).map(([k, v]) => `${k}=${v === true ? 'on' : 'off'}`).join(', '));
    else fail('auth options', `HTTP ${o.status}`);
    if (tokens.admin) {
      const p = await req(B.data, '/upkeep/preview', { token: tokens.admin });
      if (p.status === 200 && p.json?.wouldRemove) {
        pass('upkeep preview', 'HTTP 200 (counts only, nothing changed)');
        for (const [k, n] of Object.entries(p.json.wouldRemove)) if (typeof n === 'number') out(`  wouldRemove.${k}: ${n}`);
        for (const [k, n] of Object.entries(p.json.trashDueByKind ?? {})) if (typeof n === 'number' && /^[a-z_]+$/.test(k)) out(`  trashDueByKind.${k}: ${n}`);
      } else fail('upkeep preview', `HTTP ${p.status}`);
      const a = await req(B.data, '/admin/audit', { token: tokens.admin });
      if (a.status === 200 && Array.isArray(a.json)) pass('admin audit', `HTTP 200, ${a.json.length} rows`); else fail('admin audit', `HTTP ${a.status}`);
      const e = await req(B.data, '/admin/email-usage', { token: tokens.admin });
      if (e.status === 200) pass('admin email usage', 'HTTP 200'); else fail('admin email usage', `HTTP ${e.status}`);
    } else fail('admin reads', 'skipped: no admin session');
    if (tokens.member) {
      const m = await req(B.data, '/me', { token: tokens.member });
      if (m.status === 200) pass('member read (/me)', 'HTTP 200'); else fail('member read (/me)', `HTTP ${m.status}`);
      const forbidden = await req(B.data, '/admin/audit', { token: tokens.member });
      if (forbidden.status === 403) pass('member refused admin', 'HTTP 403'); else fail('member refused admin', `HTTP ${forbidden.status}`);
    } else fail('member read (/me)', 'skipped: no member session');

    // 3. What must not work.
    const before = tailText.length;
    const out1 = await req(B.data, '/auth/email/start', { method: 'POST', body: { email: OUTSIDER } });
    if (out1.status === 503 && out1.json?.error === 'email_not_set_up') pass('outsider gets no code', 'HTTP 503 email_not_set_up');
    else fail('outsider gets no code', `HTTP ${out1.status}`);
    await sleep(Math.min(codeWait, 10000));
    if (!anyCodeLine(tailText.slice(before))) pass('outsider code not logged', 'no code line in the tail');
    else fail('outsider code not logged', 'a code line appeared in the tail');
    const anon = await req(B.data, '/me');
    if (anon.status === 401) pass('no token on a member route', 'HTTP 401'); else fail('no token on a member route', `HTTP ${anon.status}`);

    // 4. The site.
    const isApp = (r) => r.status === 200 && /text\/html/i.test(r.type) && /<div id="root"/i.test(r.text);
    const home = await req(B.web, '/');
    if (isApp(home)) pass('site /', 'HTTP 200 HTML'); else fail('site /', `HTTP ${home.status}`);
    const deep = await req(B.web, '/sign-in');
    if (isApp(deep)) pass('site /sign-in', 'HTTP 200 HTML (single-page fallback)'); else fail('site /sign-in', `HTTP ${deep.status}`);
    const refs = [...new Set([...home.text.matchAll(/<(?:script|link)[^>]+(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
    let names = false; let forbiddenHit = false;
    for (const ref of refs) {
      const js = await req(B.web, ref);
      if (js.status !== 200) continue;
      if (js.text.includes(HOSTS.data)) names = true;
      if (FORBIDDEN_HOSTS.test(js.text)) forbiddenHit = true;
    }
    if (refs.length && names && !forbiddenHit) pass('site bundle', `${refs.length} entry chunk(s): call the rehearsal data host, name no real api./media. or Supabase host`);
    else fail('site bundle', `${refs.length} entry chunk(s): rehearsal host ${names ? 'found' : 'missing'}, real host ${forbiddenHit ? 'found' : 'absent'}`);

    // 5. Media.
    // The media Worker answers its health on GET / ({"ok":true,"service":"ifc-media",...}), as smoke-production.sh checks.
    const mh = await req(B.media, '/');
    const mOk = mh.status === 200 && mh.json?.ok === true && mh.json?.service === 'ifc-media';
    if (mOk) pass('media /', 'HTTP 200, ifc-media ok'); else fail('media /', `HTTP ${mh.status}`);

    // 6. The upkeep itself, only when asked.
    if (String(env.RUN_UPKEEP) === 'true') {
      if (!tokens.admin) fail('upkeep run', 'skipped: no admin session');
      else {
        const r = await req(B.data, '/upkeep/run', { method: 'POST', token: tokens.admin, body: {} });
        if (r.status === 200 && r.json && typeof r.json === 'object') {
          pass('upkeep run', 'HTTP 200');
          for (const [k, n] of Object.entries(r.json)) if (typeof n === 'number') out(`  removed.${k}: ${n}`);
        } else fail('upkeep run', `HTTP ${r.status}`);
      }
    } else out('SKIP upkeep run - run_upkeep is false');
  } finally {
    // 7. Sign out both testers, then stop the tail.
    for (const [who, token] of Object.entries(tokens)) {
      if (!token) continue;
      const r = await req(B.data, '/auth/sign-out', { method: 'POST', token, body: {} });
      if (r.status === 200) pass(`${who} sign-out`, 'HTTP 200'); else fail(`${who} sign-out`, `HTTP ${r.status}`);
    }
    tail.kill('SIGTERM');
    rmSync(dir, { recursive: true, force: true });
  }
  out(failed ? `${failed} check(s) failed.` : 'All rehearsal checks passed.');
  return failed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((failed) => process.exit(failed ? 1 : 0), (e) => { console.log(`FAIL check-rehearsal - ${String(e?.message ?? e).slice(0, 200)}`); process.exit(1); });
}
