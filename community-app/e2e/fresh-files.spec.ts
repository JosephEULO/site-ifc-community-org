/**
 * The blank page after a release (RELEASE-001) in a real browser, with a real saved wrong copy: a small local site serves
 * index.html's own recovery script, a main file that imports a second one, and the headers production had on Dec 28, 2026:
 * for a while the second file's address answers with the page itself, and the browser is told to keep that for four hours.
 */
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const page_ = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
const at = page_.lastIndexOf('<script>', page_.indexOf('ifcRecoverFiles'));
const recovery = page_.slice(at, page_.indexOf('</script>', at) + '</script>'.length);
const HOURS = 'public, max-age=14400, must-revalidate';

/** `bad(n)` says whether the nth request for `wrong` (the second file, or the style) gets the page instead of the file. */
async function site(withRecovery: boolean, bad: (n: number) => boolean, wrong = '/assets/labels-1.js') {
  let recovers = withRecovery;
  const html = () => `<!doctype html><html lang="en"><head><meta charset="utf-8">${recovers ? recovery : ''}
    <script type="module" crossorigin src="/assets/index-1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/labels-1.js">
    <link rel="stylesheet" crossorigin href="/assets/index-1.css"></head><body><div id="root"></div></body></html>`;
  let asked = 0;
  const server: Server = createServer((req, res) => {
    const send = (type: string, body: string, cache: string) => { res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' }); res.end(body); };
    if (req.url === wrong && bad(++asked)) return send('text/html; charset=utf-8', html(), HOURS);
    if (req.url === '/assets/index-1.js') return send('application/javascript', "import { word } from './labels-1.js'; document.getElementById('root').textContent = word;", HOURS);
    if (req.url === '/assets/labels-1.js') return send('application/javascript', "export const word = 'The app started';", HOURS);
    if (req.url === '/assets/index-1.css') return send('text/css', '#root { color: rgb(1, 2, 3) }', HOURS);
    return send('text/html; charset=utf-8', html(), 'public, max-age=0, must-revalidate');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, asked: () => asked, release: () => { recovers = true; }, close: () => { server.closeAllConnections(); return new Promise((done) => server.close(done)); } };
}

test('without the recovery the page stays blank, reload after reload (the fault itself)', async ({ page }) => {
  const s = await site(false, (n) => n === 1);
  await page.goto(s.url);
  await page.goto('about:blank');
  await page.goto(s.url);
  await expect(page.locator('#root')).toHaveText('');
  expect(s.asked()).toBe(1); // the browser never asked again: it kept the wrong copy
  await s.close();
});

test('with it the wrong copy is replaced and the app starts by itself', async ({ page }) => {
  const s = await site(true, (n) => n === 1);
  await page.goto(s.url);
  await expect(page.locator('#root')).toHaveText('The app started');
  await expect(page.locator('#ifc-fresh-files')).toHaveCount(0);
  await s.close();
});

test('someone already stuck on a blank page is freed by the next load once this is live', async ({ page }) => {
  const s = await site(false, (n) => n === 1);
  await page.goto(s.url);
  await expect(page.locator('#root')).toHaveText('');
  s.release();
  await page.goto('about:blank');
  await page.goto(s.url);
  await expect(page.locator('#root')).toHaveText('The app started');
  expect(s.asked()).toBe(2);
  await s.close();
});

test('a wrong copy of the style file is replaced too', async ({ page }) => {
  const s = await site(true, (n) => n === 1, '/assets/index-1.css');
  await page.goto(s.url);
  await expect(page.locator('#root')).toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('#root')).toHaveText('The app started');
  await expect(page.locator('#ifc-fresh-files')).toHaveCount(0);
  await s.close();
});

test('it keeps trying for a few seconds while the release spreads, and says so', async ({ page }) => {
  const s = await site(true, (n) => n <= 3);
  await page.goto(s.url);
  await expect(page.getByRole('status')).toHaveText('Getting the newest version of the site…');
  await expect(page.locator('#root')).toHaveText('The app started', { timeout: 30_000 });
  await s.close();
});
