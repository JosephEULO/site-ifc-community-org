#!/usr/bin/env node
// Browser tests as part of `pnpm test` (owner, Dec 18, 2026: browser tests in the default run; review L6, Dec 19).
// Runs e2e/ (Playwright: Chromium at 1280 and 390, the preview data, nothing sent) wherever Playwright and its Chromium
// are installed. Where they aren't (a Cloudflare build, a fresh clone before `pnpm exec playwright install chromium`), it
// says so plainly and skips, unless E2E_REQUIRED=1 or --required (CI and `pnpm test:e2e`), when a missing browser is a failure.
// E2E=0 skips on purpose. Exit code: Playwright's own.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const required = process.env.E2E_REQUIRED === '1' || args.includes('--required');
const skip = (why) => {
  const line = `Browser tests (e2e/): ${why}`;
  if (required) { console.error(`${line}\nE2E_REQUIRED=1, so this is a failure.`); process.exit(1); }
  console.warn(`${line}\nSkipped. Install with: pnpm exec playwright install chromium (then pnpm test, or pnpm test:e2e).`);
  process.exit(0);
};
if (process.env.E2E === '0') { console.warn('Browser tests (e2e/): skipped (E2E=0).'); process.exit(0); }

// The app's own @playwright/test first; else a playwright installed for this machine (NODE_PATH or global).
const require = createRequire(join(app, 'package.json'));
let cli = null;
let pw = null;
for (const name of ['@playwright/test', 'playwright']) {
  try {
    const pkg = require.resolve(`${name}/package.json`);
    pw = require(name === '@playwright/test' ? '@playwright/test' : 'playwright');
    cli = join(dirname(pkg), 'cli.js');
    break;
  } catch { /* not here */ }
}
if (!cli || !existsSync(cli)) skip('Playwright is not installed.');
let exe = '';
try { exe = pw.chromium.executablePath(); } catch { /* no browser for this version */ }
if (!exe || !existsSync(exe)) skip('Playwright’s Chromium is not installed.');

const r = spawnSync(process.execPath, [cli, 'test', '-c', 'e2e/playwright.config.ts', ...args.filter((a) => a !== '--required')], { cwd: app, stdio: 'inherit', env: process.env });
process.exit(r.status ?? 1);
