#!/usr/bin/env node
/**
 * The module kit's import rule (KIT-001), run by check.mjs (`pnpm check:modules`, and so by `pnpm build`). The repo has
 * no ESLint, so this is a small scanner with the same effect as an import-boundary lint rule:
 *
 *   Inside modules/<folder>/   a file may import only
 *     - files in its own folder,
 *     - the app's public door, src/core/public.ts (as '@/core/public' or a relative path),
 *     - the data service's public door, cloudflare/data/src/public.js,
 *     - npm packages,
 *     - in tests/worker/ and tests/e2e/ only, the data service's test helpers (cloudflare/data/test/helpers.mjs),
 *     - and, in its vitest.config.ts only, the shared Vitest set-up (vitest.module.ts).
 *     Never another module's files, and never the app's or the data service's private code (a "deep import").
 *   Outside modules/           only the generated wiring (*.generated.*) may import a module's files.
 *
 * vi.mock('<path>') counts as an import: a test that mocks a private file depends on it just the same.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, MODULES_DIR } from './manifest.mjs';

const CODE = /\.(ts|tsx|js|mjs|jsx)$/;
const SPEC = /\bimport\s+(?:type\s+)?[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bexport\s+[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)|\bvi\.(?:mock|doMock)\(\s*['"]([^'"]+)['"]/g;

/** Every import specifier in a file's text, with its line. */
export function specifiersOf(code) {
  const out = [];
  for (const m of code.matchAll(SPEC)) {
    const spec = m.slice(1).find(Boolean);
    out.push({ spec, line: code.slice(0, m.index).split('\n').length });
  }
  return out;
}

const strip = (p) => p.replace(/\.(ts|tsx|js|mjs|jsx)$/, '').replace(/[\\/]index$/, '');

/** The problems with one file's imports. `file` is its absolute path. */
export function importProblemsIn(file, code, appRoot = APP) {
  const modulesDir = join(appRoot, 'modules');
  const rel = relative(appRoot, file).split(sep).join('/');
  const problems = [];
  const PUBLIC_APP = strip(join(appRoot, 'src', 'core', 'public.ts'));
  const PUBLIC_DATA = strip(join(appRoot, 'cloudflare', 'data', 'src', 'public.js'));
  const HELPERS = strip(join(appRoot, 'cloudflare', 'data', 'test', 'helpers.mjs'));
  const VITEST = strip(join(appRoot, 'vitest.module.ts'));
  const inModule = rel.startsWith('modules/');
  const folder = inModule ? rel.split('/')[1] : null;
  for (const { spec, line } of specifiersOf(code)) {
    const at = `${rel}:${line}`;
    if (inModule) {
      if (spec === '@/core/public') continue;
      if (spec.startsWith('@/')) { problems.push(`${at}: imports '${spec}'. A module may use the app only through '@/core/public'`); continue; }
      if (!spec.startsWith('.') && !spec.startsWith('/')) continue; // an npm package
      const target = resolve(dirname(file), spec);
      const t = strip(target);
      if (t === PUBLIC_APP || t === PUBLIC_DATA) continue;
      if (t === HELPERS && /^modules\/[^/]+\/tests\/(worker|e2e)\//.test(rel)) continue;
      if (t === VITEST && rel === `modules/${folder}/vitest.config.ts`) continue;
      if (target.startsWith(join(modulesDir, folder) + sep) || target === join(modulesDir, folder)) continue;
      const where = relative(appRoot, target).split(sep).join('/');
      problems.push(where.startsWith('modules/')
        ? `${at}: imports another module's file (${where}). Modules talk only through the public doors`
        : `${at}: deep import of private code (${where}). Use src/core/public.ts or cloudflare/data/src/public.js`);
    } else {
      if (/\.generated\.(ts|js)$/.test(rel)) continue;
      let target = null;
      if (spec.startsWith('.')) target = resolve(dirname(file), spec);
      else if (spec.startsWith('@/')) target = join(appRoot, 'src', spec.slice(2));
      if (target && (target.startsWith(modulesDir + sep) || target === modulesDir)) {
        problems.push(`${at}: imports a module's file directly (${relative(appRoot, target).split(sep).join('/')}). Only the generated wiring (*.generated.*) may; run \`pnpm gen:modules\``);
      }
    }
  }
  return problems;
}

function walk(dir, skip = new Set(['node_modules', 'dist', 'dist-preview', '.wrangler'])) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    if (skip.has(f)) return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p, skip) : CODE.test(f) ? [p] : [];
  });
}

/** Every import problem in the repo: module files, and outside code that reaches into modules/. */
export function importProblems(appRoot = APP) {
  const files = [
    ...walk(join(appRoot, 'modules')),
    ...walk(join(appRoot, 'src')),
    ...walk(join(appRoot, 'superadmin', 'src')),
    ...walk(join(appRoot, 'cloudflare')),
  ];
  return files.flatMap((f) => importProblemsIn(f, readFileSync(f, 'utf8'), appRoot));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = importProblems();
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('Module imports: 0 problem(s)');
}

export { MODULES_DIR };
