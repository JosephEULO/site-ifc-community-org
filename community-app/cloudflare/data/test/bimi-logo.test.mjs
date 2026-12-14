// The BIMI logo (public/bimi/logo.svg) must reach mail providers as an SVG. The site serves the built app as static
// assets with a single-page-app fallback: any path with no file behind it answers with index.html (text/html), which is
// what https://community.theindiefilmcollective.org/bimi/logo.svg would answer without the file. This serves the app's real
// public/ folder through Cloudflare's local asset server, with the same fallback the sites use, and checks that the logo
// comes back as image/svg+xml while an app route still gets index.html. It also checks the file against the SVG Tiny
// PS rules mail providers enforce (scripts/bimi/check_svg_tiny_ps.py is the fuller checker).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';

const publicDir = new URL('../../../public/', import.meta.url).pathname;
const logoPath = publicDir + 'bimi/logo.svg';

test('BIMI logo: served as image/svg+xml, not swallowed by the single-page-app fallback', async () => {
  const site = mkdtempSync(join(tmpdir(), 'bimi-site-'));
  try {
    cpSync(publicDir, site, { recursive: true });
    writeFileSync(join(site, 'index.html'), '<!doctype html><title>app shell</title>');
    const mf = new Miniflare({
      modules: true, script: 'export default { fetch() { return new Response("worker", { status: 500 }) } }',
      compatibilityDate: '2026-08-01',
      assets: { directory: site, routerConfig: { has_user_worker: false }, assetConfig: { not_found_handling: 'single-page-application' } },
    });
    try {
      const get = (p) => mf.dispatchFetch('https://community.theindiefilmcollective.org' + p, { headers: { Accept: 'text/html,*/*', 'Sec-Fetch-Mode': 'navigate' } });
      const logo = await get('/bimi/logo.svg');
      assert.equal(logo.status, 200);
      assert.match(logo.headers.get('content-type'), /^image\/svg\+xml/);
      const body = await logo.text();
      assert.match(body, /^<svg[\s>]/);
      assert.equal(body, readFileSync(logoPath, 'utf8'));
      // The fallback is really on: an app route still answers with the app shell.
      const route = await get('/spaces/anything');
      assert.match(route.headers.get('content-type'), /^text\/html/);
      assert.match(await route.text(), /app shell/);
    } finally { await mf.dispose(); }
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('BIMI logo: SVG Tiny PS shape (square, solid background, title, no scripts or links, under 32 KB)', () => {
  const svg = readFileSync(logoPath, 'utf8');
  assert.ok(statSync(logoPath).size < 32 * 1024);
  const root = svg.match(/^<svg\b[^>]*>/)[0];
  assert.match(root, /\bversion="1\.2"/);
  assert.match(root, /\bbaseProfile="tiny-ps"/);
  assert.match(root, /\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  const [, , , w, h] = root.match(/\bviewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/);
  assert.equal(w, h);
  assert.doesNotMatch(root, /\s(x|y)="/);
  assert.match(svg, /<title>[^<]+<\/title>/);
  assert.match(svg, /<rect\b[^>]*width="100%"|<rect\b[^>]*width="1620"/);
  for (const banned of [/<script/i, /<image/i, /<a[\s>]/i, /<foreignObject/i, /<animate/i, /<style/i, /xlink:href/i, /\son\w+=/i, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/]) {
    assert.doesNotMatch(svg, banned);
  }
});
