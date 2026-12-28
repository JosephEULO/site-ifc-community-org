// The separate Super Admin site (community-app/superadmin/, Dec 13): its deploy workflow and its page headers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('deploy-superadmin.yml: manual, a full sha on main, only the Pages project ifc-superadmin', () => {
  const y = read('../../../../.github/workflows/deploy-superadmin.yml');
  assert.match(y, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(y, /^\s+(push|pull_request|schedule|workflow_run):/m);
  assert.match(y, /environment: production/);
  assert.match(y, /git merge-base --is-ancestor "\$SHA" origin\/main/);
  const deploys = y.split('\n').filter((l) => /\$WRANGLER\s/.test(l));
  assert.deepEqual(deploys.map((l) => l.trim()), ['run: $WRANGLER pages deploy superadmin/dist --project-name ifc-superadmin --branch main --commit-hash "$SHA" --commit-dirty=false']);
  assert.doesNotMatch(y, /wrangler (deploy|d1|r2|secret)\b|\$WRANGLER (deploy|d1|r2|secret)\b/);
  assert.match(y, /VITE_DATA_URL: https:\/\/api\.theindiefilmcollective\.org/);
  assert.match(y, /vitest run --project superadmin/);
});

test('superadmin site: not indexed, not framed, and its pages may only call the production data service', () => {
  const h = read('../../../superadmin/public/_headers');
  assert.match(h, /X-Robots-Tag: noindex, nofollow/);
  assert.match(h, /frame-ancestors 'none'/);
  assert.match(h, /connect-src 'self' https:\/\/api\.theindiefilmcollective\.org;/);
  assert.match(read('../../../superadmin/public/robots.txt'), /Disallow: \//);
  assert.match(read('../../../superadmin/index.html'), /<meta name="robots" content="noindex, nofollow" \/>/);
  // It never makes accounts: no join flag anywhere in its sign-in.
  const code = read('../../../superadmin/src/api.ts').split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /join/);
});
