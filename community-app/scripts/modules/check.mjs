/**
 * The module kit's checker (KIT-001; `pnpm check:modules`, run by `pnpm build` and by src/core/modules/kit.test.ts). It fails when a
 * module manifest
 *   - starts on (defaultOn true) or has no level rule,
 *   - names a parent that doesn't exist (a module, a core area, or another kit module),
 *   - is missing from either Super Admin area (Admin › Modules reads the generated manifest list; the Super Admin site
 *     reads the generated catalog) or has no label in one of the four languages,
 *   - has a migration outside its reserved block (modules/MIGRATION-BLOCKS.md), a number used twice, or a migration that
 *     touches a table it does not own (another module's, or one of the existing site's).
 *   - has worker or end-to-end tests (tests/worker, tests/e2e) that the data Worker's `npm test` doesn't list
 *     (cloudflare/data/package.json scripts.test is an explicit list, so a file left out would never run).
 * It also runs the import-boundary check (check-imports.mjs).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, DATA, LANGS, MODULES_DIR, filesIn, readManifests, reservedBlocks, tablesTouched } from './manifest.mjs';
import { generatedFiles } from './generate.mjs';
import { importProblems } from './check-imports.mjs';

const CORE_AREAS = ['core_signin', 'core_profiles', 'core_feed', 'core_spaces', 'core_guides', 'core_admin'];

/** The switches the Super Admin site lists: cloudflare/data/src/moduleCatalog.js, read as data. */
async function catalogIds() {
  const { MODULE_CATALOG } = await import(pathToFileURL(join(DATA, 'src', 'moduleCatalog.js')).href + `?t=${Date.now()}`);
  return MODULE_CATALOG.modules;
}

/** Tables the existing site's migrations create (not module copies). */
function siteTables(kitFiles) {
  const out = new Set();
  for (const f of readdirSync(join(DATA, 'migrations'))) {
    if (!f.endsWith('.sql') || kitFiles.has(f)) continue;
    const sql = readFileSync(join(DATA, 'migrations', f), 'utf8').toLowerCase();
    for (const m of sql.matchAll(/\bcreate\s+(?:virtual\s+)?table\s+(?:if\s+not\s+exists\s+)?"?([a-z0-9_]+)"?/g)) out.add(m[1]);
  }
  return out;
}

/** Migration files that the repo's own (non-sample) kit modules copy into cloudflare/data/migrations. */
function repoCopies() {
  const out = new Set();
  for (const m of readManifests(MODULES_DIR).manifests) if (!m.sample) for (const f of filesIn(m.folder, 'migrations', MODULES_DIR)) out.add(f);
  return out;
}

export async function checkModules({ dir = MODULES_DIR, catalog, imports = true } = {}) {
  const { manifests, problems } = readManifests(dir);
  const all = catalog ?? (await catalogIds());
  const kitIds = new Set(manifests.map((m) => m.id));
  const legacy = all.filter((m) => !kitIds.has(m.id));
  const legacyIds = new Set(legacy.map((m) => m.id));

  // Ids and parents.
  const seen = new Set();
  for (const m of manifests) {
    if (seen.has(m.id)) problems.push(`${m.id}: two modules use this id`);
    seen.add(m.id);
    if (legacyIds.has(m.id)) problems.push(`${m.id}: an existing switch already has this id`);
    if (m.parent) {
      const p = legacy.find((x) => x.id === m.parent);
      const k = manifests.find((x) => x.id === m.parent);
      const ok = CORE_AREAS.includes(m.parent) || (p && p.level !== 'feature') || (k && k.kind === 'module');
      if (!ok) problems.push(`${m.id}: parent ${m.parent} doesn't exist (it must be a module, a core area or a kit module)`);
    }
  }

  // Both Super Admin areas: the generated files are current, and the catalog lists every non-sample module.
  let generated;
  try { generated = generatedFiles(dir); } catch (e) { generated = new Map(); problems.push(e.message); }
  if (dir === MODULES_DIR) {
    for (const [path, text] of generated) {
      const full = join(APP, path);
      if (!existsSync(full) || readFileSync(full, 'utf8') !== text) problems.push(`${path} is out of date: run \`pnpm gen:modules\``);
    }
  }
  const listed = generated.get('src/core/modules/manifests.generated.ts') ?? '';
  for (const m of manifests) {
    if (!listed.includes(`"id": ${JSON.stringify(m.id)}`)) problems.push(`${m.id}: not in Admin › Modules (src/core/modules/manifests.generated.ts)`);
    if (!m.sample && !all.some((c) => c.id === m.id)) problems.push(`${m.id}: not in the Super Admin site's catalog (cloudflare/data/src/moduleCatalog.js): run \`pnpm gen:modules\``);
    if (m.sample && all.some((c) => c.id === m.id)) problems.push(`${m.id}: a sample must never be in the catalog`);
    for (const lang of LANGS) {
      const f = join(dir, m.folder, 'i18n', `${lang}.json`);
      let t = null;
      try { t = JSON.parse(readFileSync(f, 'utf8')); } catch { /* reported below */ }
      if (!t?.module?.label || !t?.module?.description) problems.push(`${m.id}: i18n/${lang}.json needs module.label and module.description (its switch in Admin › Modules)`);
    }
  }

  // Migrations.
  const blocks = reservedBlocks(dir);
  const ranges = [...blocks.entries()].sort((a, b) => a[1][0] - b[1][0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i][1][0] <= ranges[i - 1][1][1]) problems.push(`MIGRATION-BLOCKS.md: ${ranges[i - 1][0]} and ${ranges[i][0]} overlap`);
  const kitCopies = new Set();
  const owner = new Map(); // table -> module id
  for (const m of manifests) for (const t of m.tables) {
    if (owner.has(t)) problems.push(`${m.id}: table ${t} is already ${owner.get(t)}'s`);
    owner.set(t, m.id);
  }
  const numbers = new Map(); // number -> file
  for (const f of readdirSync(join(DATA, 'migrations')).filter((x) => x.endsWith('.sql'))) {
    const n = Number(f.slice(0, 4));
    const copyOf = manifests.find((m) => !m.sample && filesIn(m.folder, 'migrations', dir).includes(f));
    if (copyOf) { kitCopies.add(f); continue; }
    // Checking a made-up modules folder (the kit's own tests): the repo's real modules' copies are theirs, not the site's.
    if (dir !== MODULES_DIR && repoCopies().has(f)) { kitCopies.add(f); continue; }
    if (n >= 100) problems.push(`cloudflare/data/migrations/${f}: numbers from 0100 belong to modules; this file has no module (add it to its module's migrations/ folder)`);
    if (numbers.has(n)) problems.push(`migration number ${f.slice(0, 4)} is used twice (${numbers.get(n)} and ${f})`);
    numbers.set(n, f);
  }
  const site = siteTables(kitCopies);
  for (const m of manifests) {
    const files = filesIn(m.folder, 'migrations', dir).filter((f) => f.endsWith('.sql'));
    if (!files.length) continue;
    const block = m.migrations?.block;
    const reserved = blocks.get(m.id);
    if (!block) { problems.push(`${m.id}: has migrations but no migrations.block in module.json`); continue; }
    if (!reserved) problems.push(`${m.id}: no block reserved in modules/MIGRATION-BLOCKS.md`);
    else if (reserved[0] !== block[0] || reserved[1] !== block[1]) problems.push(`${m.id}: module.json's block ${block.join('–')} is not the one reserved (${reserved.join('–')})`);
    for (const f of files) {
      if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(f)) { problems.push(`${m.id}: migration ${f} must be named NNNN_name.sql`); continue; }
      const n = Number(f.slice(0, 4));
      if (n < block[0] || n > block[1]) problems.push(`${m.id}: migration ${f} is outside its block ${block.join('–')}`);
      if (numbers.has(n)) problems.push(`migration number ${f.slice(0, 4)} is used twice (${numbers.get(n)} and modules/${m.folder}/migrations/${f})`);
      numbers.set(n, `modules/${m.folder}/migrations/${f}`);
      for (const t of tablesTouched(readFileSync(join(dir, m.folder, 'migrations', f), 'utf8'))) {
        if (owner.get(t) === m.id && !site.has(t)) continue;
        const whose = owner.get(t) ?? (site.has(t) ? 'the existing site' : null);
        problems.push(`${m.id}: migration ${f} touches table ${t}, which is ${whose ? `${whose}'s` : 'not in its tables list'}; a module's migrations only add its own tables`);
      }
    }
  }

  // Worker and end-to-end tests: the data Worker's npm test runs an explicit list (scripts.test), so each file must be in it.
  if (dir === MODULES_DIR) {
    const listed = new Set(JSON.parse(readFileSync(join(DATA, 'package.json'), 'utf8')).scripts.test.split(/\s+/));
    for (const m of manifests) for (const kind of ['worker', 'e2e']) {
      for (const f of filesIn(m.folder, join('tests', kind), dir).filter((x) => x.endsWith('.test.mjs'))) {
        const path = `../../modules/${m.folder}/tests/${kind}/${f}`;
        if (!listed.has(path)) problems.push(`${m.id}: ${path.slice(6)} is not in cloudflare/data/package.json scripts.test (add ${path})`);
      }
    }
  }

  if (imports) problems.push(...importProblems());
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = await checkModules();
  if (problems.length) {
    console.error(`Module kit check: ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Module kit check: 0 problem(s)');
}
