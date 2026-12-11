/**
 * Makes the functions Worker's sources from the Supabase Edge Functions, so there is one copy of each function and
 * nothing to keep in step by hand. It copies supabase/functions into .generated/functions and changes three things:
 *   - `npm:` imports (Deno's way) become plain package imports (supabase-js and the Claude SDK);
 *   - `Deno.serve(handler)` becomes registerFunction('<name>', handler), so one Worker can hold them all;
 *   - each function first imports ../../../src/registry, which also gives them Deno.env on Cloudflare.
 * Then it writes .generated/worker.ts, the Worker's entry: every function, then the router (src/index.ts).
 * optimise-image stays on Supabase (its job moved to the media Worker, cloudflare/media).
 *
 * Run by the tests and the deploy workflow; .generated is never committed.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const source = join(root, '../../supabase/functions');
const out = join(root, '.generated');
export const SKIP = ['optimise-image'];

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export function rewrite(code, name) {
  let next = code.replace(/from 'npm:(@?[a-z0-9-]+(?:\/[a-z0-9-]+)?)@[^']+'/g, "from '$1'");
  if (name) {
    if (!/\bDeno\.serve\(/.test(next)) throw new Error(`${name}: no Deno.serve( to register`);
    next = next.replace(/\bDeno\.serve\(/, `registerFunction(${JSON.stringify(name)}, `);
    next = `import { registerFunction } from '../../../src/registry';\n${next}`;
  }
  return next;
}

export function generate() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'functions'), { recursive: true });
  const names = readdirSync(source).filter((d) => !d.startsWith('_') && !SKIP.includes(d) && statSync(join(source, d)).isDirectory()).sort();
  cpSync(join(source, '_shared'), join(out, 'functions/_shared'), { recursive: true, filter: (p) => !p.endsWith('.test.ts') });
  for (const f of walk(join(out, 'functions/_shared'))) if (f.endsWith('.ts')) writeFileSync(f, rewrite(readFileSync(f, 'utf8')));
  for (const name of names) {
    mkdirSync(join(out, 'functions', name), { recursive: true });
    for (const f of readdirSync(join(source, name))) {
      if (f.endsWith('.test.ts')) continue;
      const code = readFileSync(join(source, name, f), 'utf8');
      writeFileSync(join(out, 'functions', name, f), rewrite(code, f === 'index.ts' ? name : undefined));
    }
  }
  const entry = [
    '// Made by scripts/generate.mjs: every function registers itself, then the router answers.',
    "import '../src/registry';",
    ...names.map((n) => `import './functions/${n}/index.ts';`),
    `export const FUNCTION_NAMES = ${JSON.stringify(names)};`,
    "export { default, PresenceRoom } from '../src/index';",
    '',
  ].join('\n');
  writeFileSync(join(out, 'worker.ts'), entry);
  return names;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = generate();
  console.log(`Generated ${names.length} functions: ${names.join(', ')}`);
}
