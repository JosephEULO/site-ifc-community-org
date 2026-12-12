// Audit M1: the live (staging) and production data API, and the media Worker that checks sign-ins against it, trust only
// the community's real sites. No *.pages.dev preview or test deploy and no localhost may receive sign-in hand-offs,
// credentialed CORS or presence. This reads the committed wrangler.jsonc files, so a later edit that adds one back fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allowedRedirect } from '../src/auth/accounts.js';
import { corsHeaders } from '../src/http.js';

/** JSON with comments and trailing commas, as wrangler reads it. Comments inside strings ("https://...") are kept. */
export function parseJsonc(text) {
  let out = ''; let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') { out += text[++i]; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && text[i + 1] === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

const read = (rel) => parseJsonc(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const REAL_SITES = [
  'https://community.theindiefilmcollective.org',
  'https://www.theindiefilmcollective.org',
  'https://theindiefilmcollective.org',
  'https://studio.theindiefilmcollective.org',
  'https://card.theindiefilmcollective.org',
  'https://festivals.theindiefilmcollective.org',
];
const isPreviewOrLocal = (o) => /\.pages\.dev$/i.test(new URL(o).hostname) || /^(localhost|127\.0\.0\.1)$/i.test(new URL(o).hostname) || !o.startsWith('https://');

const data = read('../wrangler.jsonc');
const media = read('../../media/wrangler.jsonc');

for (const envName of ['staging', 'production']) {
  test(`data ${envName}: ALLOWED_ORIGINS is exactly the real sites (no pages.dev, no localhost)`, () => {
    const origins = list(data.env[envName].vars.ALLOWED_ORIGINS);
    assert.deepEqual(origins.filter(isPreviewOrLocal), []);
    assert.deepEqual([...origins].sort(), [...REAL_SITES].sort());
  });

  test(`data ${envName}: a pages.dev or localhost address gets no CORS and no sign-in hand-off`, () => {
    const env = { ALLOWED_ORIGINS: data.env[envName].vars.ALLOWED_ORIGINS };
    for (const bad of ['https://ifc-staging.pages.dev', 'https://cloud-save-test.ifc-member-card.pages.dev',
      'https://signin-preview.ifc-festivals.pages.dev', 'http://localhost:5173']) {
      assert.deepEqual(corsHeaders(new Request('https://api.test/health', { headers: { Origin: bad } }), env), {}, bad);
      assert.equal(allowedRedirect(env, `${bad}/auth/callback`), null, bad);
    }
    for (const good of REAL_SITES) {
      assert.equal(corsHeaders(new Request('https://api.test/health', { headers: { Origin: good } }), env)['Access-Control-Allow-Origin'], good);
      assert.equal(allowedRedirect(env, `${good}/auth/callback`), `${good}/auth/callback`);
    }
  });
}

test('media staging and production: APP_ORIGINS is the community only', () => {
  for (const vars of [media.vars, media.env.production.vars]) {
    assert.deepEqual(list(vars.APP_ORIGINS), ['https://community.theindiefilmcollective.org']);
  }
});

test('parseJsonc keeps // inside strings and drops comments and trailing commas', () => {
  assert.deepEqual(parseJsonc('{ // c\n "a": "https://x.test", /* b */ "b": [1,2,], }'), { a: 'https://x.test', b: [1, 2] });
});
