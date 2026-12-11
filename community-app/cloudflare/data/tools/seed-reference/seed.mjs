#!/usr/bin/env node
// Reference rows for a FRESH dev database (roles, departments, role categories, the Lounge, the Lab, module tiers,
// tier prices, resource categories), with the values Supabase's migrations give a fresh install.
//
//   node tools/seed-reference/seed.mjs print                                                   the SQL, nothing run
//   node tools/seed-reference/seed.mjs load --database ifc-community-dev --confirm ifc-community-dev           remote dev D1
//   node tools/seed-reference/seed.mjs load --database ifc-community-dev --confirm ifc-community-dev --local   wrangler dev's local copy
//
// Only ever for ifc-community-dev, after `npm run migrate:dev` (0001 to 0007), before anyone signs up. Staging and
// production get these rows from the data move (tools/move-data), which refuses a database that already has them;
// a seeded database is therefore not a move target. load refuses a database that has any of these rows, or members
// (add --allow-members for a dev database that only has test sign-ins).
// load needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (remote) like the move does.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedSql, checkSql, freshProblems } from './reference.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k) => { const i = args.indexOf('--' + k); return i > 0 ? args[i + 1] : undefined; };
const workerRoot = join(new URL('.', import.meta.url).pathname, '..', '..');

function wrangler(argv) {
  return execFileSync('npx', ['wrangler', ...argv], { cwd: workerRoot, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
}

function load() {
  const database = opt('database');
  if (!database || opt('confirm') !== database) throw new Error('give --database ifc-community-dev and --confirm ifc-community-dev');
  if (database !== 'ifc-community-dev') throw new Error('only ifc-community-dev: staging and production get these rows from the data move');
  const where = args.includes('--local') ? ['--local'] : ['--remote'];
  const envArgs = ['--env', '']; // the top level of wrangler.jsonc (dev), as move.mjs does
  const row = JSON.parse(wrangler(['d1', 'execute', database, ...where, '--json', ...envArgs, '--command', checkSql()]))[0].results[0];
  const problems = freshProblems(row, { allowMembers: args.includes('--allow-members') });
  if (problems.length) throw new Error(`${database} is not a fresh database, so nothing was loaded:\n  ${problems.join('\n  ')}`);
  const file = join(mkdtempSync(join(tmpdir(), 'seed-reference-')), 'seed.sql');
  writeFileSync(file, seedSql());
  wrangler(['d1', 'execute', database, ...where, '--yes', ...envArgs, '--file', file]);
  const after = JSON.parse(wrangler(['d1', 'execute', database, ...where, '--json', ...envArgs, '--command', checkSql()]))[0].results[0];
  console.log(`seeded ${database} (${where[0].slice(2)}): ${after.roles} roles, ${after.departments} departments, ${after.role_categories} role categories, `
    + `${after.spaces} Spaces, ${after.module_access} module tiers, ${after.tier_plans} tier prices, ${after.resource_categories} resource categories`);
}

const run = { print: () => process.stdout.write(seedSql()), load }[cmd];
if (!run) { console.error('commands: print | load --database ifc-community-dev --confirm ifc-community-dev [--local]'); process.exit(2); }
try { run(); } catch (e) { console.error(e.message); process.exit(1); }
