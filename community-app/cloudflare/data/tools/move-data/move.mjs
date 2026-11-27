#!/usr/bin/env node
// The Supabase -> D1 data move.
//
//   node tools/move-data/move.mjs export --out <dir>                 read every table from Supabase (read only)
//   node tools/move-data/move.mjs build  --out <dir>                 translate the rows and write the SQL files
//   node tools/move-data/move.mjs load-local  --out <dir>            dry run: load into a local D1, check counts
//   node tools/move-data/move.mjs load-remote --out <dir> --database ifc-community-staging --confirm ifc-community-staging
//
// export needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (GitHub secret, never typed in chat).
// load-remote needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Supabase is only ever read.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { schema, tablesToMove, loadOrder, translateRow, buildFiles, compareCounts, SKIP, readAuthEmails, emailGaps, firstJson } from './lib.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i > 0 ? args[i + 1] : d; };
const out = opt('out', 'move-out');
const here = new URL('.', import.meta.url).pathname;
const workerRoot = join(here, '..', '..');

function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

async function exportFromSupabase() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (set as GitHub secrets)');
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  mkdirSync(join(out, 'raw'), { recursive: true });
  const counts = {};
  for (const t of tablesToMove()) {
    if (t.schema !== 'public') continue;
    const rows = [];
    let total = null;
    for (let from = 0; ; from += 1000) {
      const res = await fetch(`${url}/rest/v1/${encodeURIComponent(t.source)}?select=*`, {
        headers: { ...h, Range: `${from}-${from + 999}`, 'Range-Unit': 'items', Prefer: 'count=exact' },
      });
      if (!res.ok && res.status !== 206) throw new Error(`reading ${t.source}: ${res.status} ${await res.text()}`);
      const page = await res.json();
      total = Number((res.headers.get('content-range') || '').split('/')[1] ?? page.length);
      rows.push(...page);
      if (rows.length >= total || page.length === 0) break;
    }
    if (rows.length !== total) throw new Error(`${t.source}: read ${rows.length} of ${total} rows`);
    counts[t.name] = total;
    writeFileSync(join(out, 'raw', t.name + '.json'), JSON.stringify(rows));
  }
  // Email addresses live in Supabase Auth, not in profiles. Only id and email are kept, member by member (readAuthEmails).
  const profiles = readJson(join(out, 'raw', 'profiles.json'));
  const { emails, report: authReport } = await readAuthEmails({ url, key, profiles });
  writeFileSync(join(out, 'raw', '_auth_report.json'), JSON.stringify(authReport, null, 1));
  console.log(`user emails: read ${authReport.read} of ${authReport.asked} members (${authReport.skippedDemoOrAi} demo or AI skipped); ` +
    `failed ${authReport.failed.length}, missing dates ${authReport.missingDates.length}, no email ${authReport.noEmail.length}`);
  for (const f of authReport.failed) console.log(`  could not read Auth record ${f.id} (${f.status})`);
  for (const id of authReport.missingDates) console.log(`  Auth record ${id} has no created_at`);
  writeFileSync(join(out, 'raw', '_auth_emails.json'), JSON.stringify(emails));
  writeFileSync(join(out, 'raw', '_counts.json'), JSON.stringify(counts, null, 1));
  const totalRows = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`exported ${Object.keys(counts).length} tables, ${totalRows} rows, ${Object.keys(emails).length} user emails`);
}

function build() {
  const raw = join(out, 'raw');
  const emails = new Map(Object.entries(existsSync(join(raw, '_auth_emails.json')) ? readJson(join(raw, '_auth_emails.json')) : {}));
  const rowsByTable = new Map();
  const problems = [];
  for (const t of tablesToMove()) {
    const p = join(raw, t.name + '.json');
    if (!existsSync(p)) continue;
    const rows = [];
    for (const r of readJson(p)) {
      try { rows.push(translateRow(t, r, { emails })); } catch (e) { problems.push(`${t.name}: ${e.message}`); }
    }
    rowsByTable.set(t.name, rows);
  }
  // Real members who would arrive without an email could not sign in: named in the report, and load-remote refuses.
  const gaps = existsSync(join(raw, 'profiles.json')) ? emailGaps(readJson(join(raw, 'profiles.json')), emails) : [];
  writeFileSync(join(raw, '_email_gaps.json'), JSON.stringify(gaps));
  if (gaps.length) console.log(`members without an email (could not sign in after the move): ${gaps.length}: ${gaps.join(', ')}`);
  if (problems.length) throw new Error('rows that could not be translated:\n' + problems.slice(0, 20).join('\n'));
  const files = buildFiles(loadOrder(), rowsByTable);
  mkdirSync(join(out, 'sql'), { recursive: true });
  files.forEach((f, i) => writeFileSync(join(out, 'sql', String(i + 1).padStart(3, '0') + '.sql'), f));
  console.log(`built ${files.length} SQL file(s) for ${[...rowsByTable.values()].reduce((a, r) => a + r.length, 0)} rows`);
}

function splitSql(sql) {
  // Migrations: one statement per ";" at a line end, trigger bodies kept whole.
  const stmts = []; let cur = '';
  for (const line of sql.split('\n')) {
    if (/^\s*--/.test(line)) continue;
    cur += line.replace(/\s--\s.*$/, '') + '\n';
    const t = cur.trim();
    const inTrigger = /\bbegin\b/i.test(t) && !/\bend;\s*$/i.test(t);
    if (/;\s*$/.test(t) && !inTrigger) { stmts.push(t); cur = ''; }
  }
  return stmts;
}

function countSql(names) {
  return 'select ' + names.map((n) => `(select count(*) from "${n}") as "${n}"`).join(', ');
}

/** What the report says about Auth emails: counts, and ids of records that could not be read, lack dates or lack an email. */
function emailLines() {
  const lines = [];
  const ar = join(out, 'raw', '_auth_report.json'), eg = join(out, 'raw', '_email_gaps.json');
  if (existsSync(ar)) {
    const a = readJson(ar);
    lines.push(`Member emails: read ${a.read} of ${a.asked} (demo or AI skipped: ${a.skippedDemoOrAi})`);
    lines.push(`Auth records that could not be read: ${a.failed.length ? a.failed.map((f) => `${f.id} (${f.status})`).join(', ') : 'none'}`);
    lines.push(`Auth records with no created_at: ${a.missingDates.length ? a.missingDates.join(', ') : 'none'}`);
  }
  if (existsSync(eg)) { const g = readJson(eg); lines.push(`Members who would arrive without an email: ${g.length ? g.join(', ') : 'none'}`); }
  return lines;
}

function report(result, extra) {
  extra = [...extra, ...emailLines()];
  const lines = ['# Data move check', '', `When: ${new Date().toISOString()}`, `Result: ${result.ok ? 'all counts match' : 'COUNTS DO NOT MATCH'}`, ...extra, '',
    '| Table | Supabase | D1 | OK |', '|---|---|---|---|',
    ...result.rows.filter((r) => r.supabase || r.d1).map((r) => `| ${r.table} | ${r.supabase} | ${r.d1} | ${r.ok ? 'yes' : 'NO'} |`),
    '', `Not moved on purpose (short-lived Supabase-only lists): ${[...SKIP].join(', ')}`];
  writeFileSync(join(out, 'report.md'), lines.join('\n') + '\n');
  writeFileSync(join(out, 'report.json'), JSON.stringify(result, null, 1));
  console.log(lines.slice(0, 4).join('\n'));
  if (!result.ok) process.exitCode = 1;
}

async function loadLocal() {
  const { Miniflare } = await import('miniflare');
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', compatibilityDate: '2026-08-01', d1Databases: { DB: 'move-dry-run' } });
  const db = await mf.getD1Database('DB');
  try {
    for (const f of readdirSync(join(workerRoot, 'migrations')).sort()) {
      for (const s of splitSql(readFileSync(join(workerRoot, 'migrations', f), 'utf8'))) await db.prepare(s).run();
    }
    for (const f of readdirSync(join(out, 'sql')).sort()) {
      // Each file runs as one all-or-nothing batch, as D1 runs a file.
      const stmts = readFileSync(join(out, 'sql', f), 'utf8').split('\n').filter((l) => l.trim());
      await db.batch(stmts.map((s) => db.prepare(s)));
    }
    const fkProblems = [];
    for (const t of tablesToMove()) {
      const r = await db.prepare(`pragma foreign_key_check("${t.name}")`).all();
      if (r.results.length) fkProblems.push(`${t.name}: ${r.results.length}`);
    }
    const names = Object.keys(readJson(join(out, 'raw', '_counts.json')));
    const target = {};
    for (let i = 0; i < names.length; i += 40) Object.assign(target, await db.prepare(countSql(names.slice(i, i + 40))).first());
    const result = compareCounts(readJson(join(out, 'raw', '_counts.json')), target);
    if (fkProblems.length) result.ok = false;
    report(result, ['Where: a local D1 copy (dry run, nothing remote was changed)', `Broken links between tables: ${fkProblems.length ? fkProblems.join(', ') : 'none'}`]);
  } finally { await mf.dispose(); }
}

function wrangler(argv, input) {
  return execFileSync('npx', ['wrangler', ...argv], { cwd: workerRoot, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] });
}

async function loadRemote() {
  const database = opt('database');
  if (!database || opt('confirm') !== database) throw new Error('give --database <name> and --confirm <same name>');
  if (!/^ifc-community-(dev|staging)$/.test(database)) throw new Error('only ifc-community-dev or ifc-community-staging');
  const envArgs = database.endsWith('staging') ? ['--env', 'staging'] : ['--env', '']; // --env "" = the top level (dev)
  // wrangler can print more after its JSON; read only the JSON and show the rest (Nov 26 load stopped on it).
  const q = (sql) => {
    const { value, rest } = firstJson(wrangler(['d1', 'execute', database, '--remote', '--json', ...envArgs, '--command', sql]));
    if (rest) console.error('wrangler also printed:', rest.slice(0, 300));
    return value[0].results;
  };
  // Refuse to load twice: the move only goes into an empty community.
  const existing = q('select count(*) as n from profiles')[0].n;
  if (existing > 0 && !args.includes('--allow-nonempty')) throw new Error(`${database} already has ${existing} members; refusing to load on top`);
  // A dev database seeded by tools/seed-reference already holds the role list and the Lounge; the move's plain inserts
  // would clash with them, so it needs a database with migrations only.
  const seeded = q('select (select count(*) from roles) + (select count(*) from spaces) as n')[0].n;
  if (seeded > 0 && !args.includes('--allow-nonempty')) throw new Error(`${database} already has roles or Spaces (seeded by tools/seed-reference?); the move needs a database with migrations only`);
  const gapsFile = join(out, 'raw', '_email_gaps.json');
  const gaps = existsSync(gapsFile) ? readJson(gapsFile) : [];
  if (gaps.length && !args.includes('--allow-missing-emails')) throw new Error(`${gaps.length} member(s) have no email and could not sign in after the move: ${gaps.join(', ')} (fix in Supabase first, or pass --allow-missing-emails)`);
  // A restore point first: D1 can go back to this moment (7 days on the free plan).
  const before = wrangler(['d1', 'time-travel', 'info', database, '--json', ...envArgs]);
  writeFileSync(join(out, 'restore-point.json'), before);
  for (const f of readdirSync(join(out, 'sql')).sort()) {
    console.log('loading', f);
    wrangler(['d1', 'execute', database, '--remote', '--yes', ...envArgs, '--file', join(out, 'sql', f)]);
  }
  const names = Object.keys(readJson(join(out, 'raw', '_counts.json')));
  const target = {};
  for (let i = 0; i < names.length; i += 40) Object.assign(target, q(countSql(names.slice(i, i + 40)))[0]);
  report(compareCounts(readJson(join(out, 'raw', '_counts.json')), target),
    [`Where: ${database} (remote)`, `Restore point saved in restore-point.json (wrangler d1 time-travel restore ${database} --bookmark <bookmark>)`]);
}

const run = { export: exportFromSupabase, build, 'load-local': loadLocal, 'load-remote': loadRemote }[cmd];
if (!run) { console.error('commands: export | build | load-local | load-remote'); process.exit(2); }
// exitCode, not exit(): exit() can drop log lines still waiting to be written (the Nov 26 run lost its "loading" lines).
Promise.resolve().then(run).catch((e) => { console.error(e.message); process.exitCode = 1; });
