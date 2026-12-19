// Every test file in test/ must be in package.json's scripts.test, or npm test and CI skip it without a word (AUD-001, Dec 2026:
// casting-auditions.test.mjs and email-senders-config.test.mjs had been left out).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('every test/*.test.mjs file is listed in scripts.test', () => {
  const listed = new Set(pkg.scripts.test.split(/\s+/).filter((x) => x.startsWith('test/')).map((x) => x.slice(5)));
  const files = readdirSync(here).filter((f) => f.endsWith('.test.mjs'));
  assert.ok(files.length > 50, `${files.length} test files found`);
  assert.deepEqual(files.filter((f) => !listed.has(f)), [], 'add these to scripts.test in package.json');
});

test('every test file named in scripts.test exists', () => {
  const files = new Set(readdirSync(here));
  const missing = pkg.scripts.test.split(/\s+/).filter((x) => x.startsWith('test/')).map((x) => x.slice(5)).filter((f) => !files.has(f));
  assert.deepEqual(missing, []);
});
