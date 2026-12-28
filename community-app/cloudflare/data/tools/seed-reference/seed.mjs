#!/usr/bin/env node
// Reference rows for a FRESH dev database (roles, departments, role categories, the Lounge, the Lab, module tiers,
// tier prices, resource categories), with the values Supabase's migrations give a fresh install.
//
//   node tools/seed-reference/seed.mjs print                                                   the SQL, nothing run
//   node tools/seed-reference/seed.mjs load --database ifc-community-dev --confirm ifc-community-dev           remote dev D1
//   node tools/seed-reference/seed.mjs load --database ifc-community-dev --confirm ifc-community-dev --local   wrangler dev's local copy
//   node tools/seed-reference/seed.mjs load --database ifc-community-staging-demo --confirm ifc-community-staging-demo
//                                                                                     the staging demo D1 (env.staging)
//
// Only for a fresh database made from the migrations, before anyone signs up: ifc-community-dev (after
// `npm run migrate:dev`) or the staging demo database ifc-community-staging-demo (since 2026-12-14; it holds demo rows
// only, never member data; see scripts/release/RELEASE.md). Production got these rows from the data move
// (tools/move-data), which refuses a database that already has them; a seeded database is therefore not a move target. load refuses a database that has any of these rows, or members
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

// The databases this may seed, and the wrangler.jsonc environment that binds each ('' is the top level, dev).
const SEED_TARGETS = Object.freeze({ 'ifc-community-dev': '', 'ifc-community-staging-demo': 'staging' });

function load() {
  const database = opt('database');
  if (!database || opt('confirm') !== database) throw new Error('give --database <name> and the same --confirm <name>');
  if (!Object.hasOwn(SEED_TARGETS, database)) throw new Error(`only ${Object.keys(SEED_TARGETS).join(' or ')}: production got these rows from the data move`);
  const where = args.includes('--local') ? ['--local'] : ['--remote'];
  const envArgs = ['--env', SEED_TARGETS[database]]; // the wrangler.jsonc environment that binds this database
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
if (!run) { console.error(`commands: print | load --database <${Object.keys(SEED_TARGETS).join('|')}> --confirm <same> [--local]`); process.exit(2); }
try { run(); } catch (e) { console.error(e.message); process.exit(1); }
