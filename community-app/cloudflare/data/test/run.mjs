#!/usr/bin/env node
// `npm test` for the data Worker (KIT-001): finds the test files itself instead of a hand-kept list in package.json, so a
// new test (or a new kit module's) can't be forgotten. It runs, with node --test, in one go:
//   test/*.test.mjs                                   the data service's own tests
//   ../../scripts/rehearsal/*.test.mjs                 the rehearsal checks
//   ../../modules/<id>/tests/worker/*.test.mjs         each kit module's data-service tests
//   ../../modules/<id>/tests/e2e/*.test.mjs            each kit module's end-to-end journeys (the Worker over HTTP)
// modules/_template is skipped (its files are only a starting point). Extra arguments go to node --test, e.g.
// `npm test -- --test-name-pattern=catalog`; file paths given as arguments run only those files.
import { existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
const data = join(here, '..');
const app = join(data, '..', '..');
const tests = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(dir, f)) : []);

export function testFiles() {
  const modules = join(app, 'modules');
  const folders = existsSync(modules) ? readdirSync(modules).filter((f) => f !== '_template' && existsSync(join(modules, f, 'module.json'))).sort() : [];
  return [
    ...tests(join(data, 'test')),
    ...tests(join(app, 'scripts', 'rehearsal')),
    ...folders.flatMap((f) => [...tests(join(modules, f, 'tests', 'worker')), ...tests(join(modules, f, 'tests', 'e2e'))]),
  ].map((f) => relative(data, f));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('-'));
  const flags = args.filter((a) => a.startsWith('-'));
  const list = files.length ? files : testFiles();
  if (flags.includes('--list')) { console.log(list.join('\n')); process.exit(0); }
  const r = spawnSync(process.execPath, ['--test', ...flags, ...list], { cwd: data, stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
