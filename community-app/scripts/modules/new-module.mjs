/**
 * `pnpm new:module <id> [--label "Name"] [--kind module|feature --parent <switch>] [--group <group>] [--sample]`
 * (KIT-001): makes modules/<id>/ from modules/_template, with its switch off, a member level, its migration block (from
 * modules/MIGRATION-BLOCKS.md, where the block must already be reserved), its words in en, es, fr and pt, and all four
 * kinds of test. Then add its tests/worker and tests/e2e files to cloudflare/data/package.json scripts.test (an explicit
 * list), run `pnpm gen:modules` to add it to both Super Admin areas, and `pnpm check:modules`.
 *
 * --sample makes a test-only sample (folder _<id>): never in the shipped catalog, its routes only answer in the tests.
 */
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GROUP_IDS, ID_RE, MODULES_DIR, reservedBlocks } from './manifest.mjs';

function files(dir) {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
}

const titleCase = (id) => id.split('_').map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

/** Makes the module's folder; returns its path. */
export function newModule(id, { label, kind = 'module', parent = null, group = 'production', sample = false, dir = MODULES_DIR } = {}) {
  if (!ID_RE.test(id)) throw new Error(`"${id}" isn't a module id: lowercase letters, digits and _, starting with a letter`);
  if (!GROUP_IDS.includes(group)) throw new Error(`group must be one of ${GROUP_IDS.join(', ')}`);
  if (kind === 'feature' && !parent) throw new Error('a feature needs --parent <switch>');
  const folder = sample ? `_${id}` : id;
  const target = join(dir, folder);
  if (existsSync(target)) throw new Error(`modules/${folder} already exists`);
  const block = reservedBlocks(dir).get(id) ?? null;
  const slug = id.replace(/_/g, '-');
  const name = label ?? titleCase(id);

  cpSync(join(dir, '_template'), target, { recursive: true });
  for (const f of files(target)) {
    const text = readFileSync(f, 'utf8');
    const out = text
      .replaceAll('modules/_template/', `modules/${folder}/`)
      .replaceAll('template_module', id)
      .replaceAll('template-module', slug)
      .replaceAll('Template module', name);
    if (out !== text) writeFileSync(f, out);
  }
  const manifestPath = join(target, 'module.json');
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  Object.assign(m, { kind, parent, group, label: name, defaultOn: false });
  if (sample) m.sample = true;
  if (block) m.migrations = { block };
  else delete m.migrations;
  writeFileSync(manifestPath, JSON.stringify(m, null, 2) + '\n');
  return target;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const VALUED = new Set(['--label', '--kind', '--parent', '--group']);
  const id = args.find((a, i) => !a.startsWith('--') && !VALUED.has(args[i - 1])) ?? '';
  try {
    const path = newModule(id, { label: opt('label'), kind: opt('kind') ?? 'module', parent: opt('parent') ?? null, group: opt('group') ?? 'production', sample: args.includes('--sample') });
    console.log(`Made ${path}. Next: fill in its MODULE.md, add its tests/worker and tests/e2e files to cloudflare/data/package.json scripts.test, then \`pnpm gen:modules\` and \`pnpm check:modules\`.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
