// Audit M1: the production data API, and the media Worker that checks sign-ins against it, trust only the community's
// real sites; staging (the release test site since 2026-12-14) trusts only the staging site. No *.pages.dev preview or test deploy and no localhost may receive sign-in hand-offs,
// credentialed CORS or presence. This reads the committed wrangler.jsonc files, so a later edit that adds one back fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allowedRedirect } from '../src/auth/accounts.js';
import { corsHeaders } from '../src/http.js';
import { SATELLITE_APPS } from '../src/apps.js';
import { parseJsonc } from './jsonc.mjs';

const read = (rel) => parseJsonc(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const REAL_SITES = [
  'https://community.theindiefilmcollective.org',
  'https://www.theindiefilmcollective.org',
  'https://theindiefilmcollective.org',
  'https://studio.theindiefilmcollective.org',
  'https://card.theindiefilmcollective.org',
  'https://festivals.theindiefilmcollective.org',
  'https://actorsstudio.theindiefilmcollective.org',
];
/** The separate Super Admin site (Dec 13): production only, never staging. */
const SUPERADMIN = 'https://superadmin.theindiefilmcollective.org';
/** Staging (since 2026-12-14) is the release test site: it trusts only itself, none of the production sites. */
const STAGING_SITE = 'https://staging.theindiefilmcollective.org';
const SITES = { staging: [STAGING_SITE], production: [...REAL_SITES, SUPERADMIN] };
const isPreviewOrLocal = (o) => /\.pages\.dev$/i.test(new URL(o).hostname) || /^(localhost|127\.0\.0\.1)$/i.test(new URL(o).hostname) || !o.startsWith('https://');

const data = read('../wrangler.jsonc');
const media = read('../../media/wrangler.jsonc');

for (const envName of ['staging', 'production']) {
  test(`data ${envName}: ALLOWED_ORIGINS is exactly the real sites (no pages.dev, no localhost)`, () => {
    const origins = list(data.env[envName].vars.ALLOWED_ORIGINS);
    assert.deepEqual(origins.filter(isPreviewOrLocal), []);
    assert.deepEqual([...origins].sort(), [...SITES[envName]].sort());
  });

  test(`data ${envName}: a pages.dev or localhost address gets no CORS and no sign-in hand-off`, () => {
    const env = { ALLOWED_ORIGINS: data.env[envName].vars.ALLOWED_ORIGINS };
    for (const bad of ['https://ifc-staging.pages.dev', 'https://cloud-save-test.ifc-member-card.pages.dev',
      'https://signin-preview.ifc-festivals.pages.dev', 'http://localhost:5173']) {
      assert.deepEqual(corsHeaders(new Request('https://api.test/health', { headers: { Origin: bad } }), env), {}, bad);
      assert.equal(allowedRedirect(env, `${bad}/auth/callback`), null, bad);
    }
    for (const good of SITES[envName]) {
      assert.equal(corsHeaders(new Request('https://api.test/health', { headers: { Origin: good } }), env)['Access-Control-Allow-Origin'], good);
      assert.equal(allowedRedirect(env, `${good}/auth/callback`), `${good}/auth/callback`);
    }
  });
}

test('superadmin.: allowed (CORS, sign-in hand-offs, passkeys) in production only, never in staging', () => {
  assert.ok(list(data.env.production.vars.ALLOWED_ORIGINS).includes(SUPERADMIN));
  assert.ok(!list(data.env.staging.vars.ALLOWED_ORIGINS).includes(SUPERADMIN));
  assert.deepEqual(list(data.env.production.vars.PASSKEY_ORIGINS), ['https://community.theindiefilmcollective.org', SUPERADMIN]);
  assert.deepEqual(list(data.env.staging.vars.PASSKEY_ORIGINS), [STAGING_SITE]);
});

test('a satellite app\'s web address is in production\'s ALLOWED_ORIGINS too: its switch and its access come together', () => {
  const origins = list(data.env.production.vars.ALLOWED_ORIGINS);
  for (const app of SATELLITE_APPS) for (const o of app.origins) assert.ok(origins.includes(o), `${app.id}: ${o}`);
  // The other way round: an address that is nobody's app would have no switch. The community's own sites are the exception.
  const own = ['https://community.theindiefilmcollective.org', 'https://www.theindiefilmcollective.org', 'https://theindiefilmcollective.org', SUPERADMIN];
  assert.deepEqual(origins.filter((o) => !own.includes(o)).sort(), SATELLITE_APPS.flatMap((a) => a.origins).sort());
});

test('media production: APP_ORIGINS is the community only; media staging: the staging site only', () => {
  assert.deepEqual(list(media.env.production.vars.APP_ORIGINS), ['https://community.theindiefilmcollective.org']);
  assert.deepEqual(list(media.vars.APP_ORIGINS), [STAGING_SITE]);
});

test('parseJsonc keeps // inside strings and drops comments and trailing commas', () => {
  assert.deepEqual(parseJsonc('{ // c\n "a": "https://x.test", /* b */ "b": [1,2,], }'), { a: 'https://x.test', b: [1, 2] });
});
