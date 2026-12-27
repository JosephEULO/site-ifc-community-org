// Opens the app (sample members, web build) at every size in the design guide and checks each page: right layout, nothing
// past the edge, nothing on the fold, targets big enough to touch; then folds it while someone types. Browser only: this is
// not a phone. Run: npm run check:sizes   Needs Chromium: CHROMIUM=/path/to/chrome, or Playwright's own.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = fileURLToPath(new URL('../', import.meta.url));
const dist = join(here, 'dist-check');
const shots = process.env.SHOTS || ''; // a folder: also keeps a picture of each page at each size
if (!process.env.KEEP_BUILD) execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist-check'], { cwd: here, stdio: 'ignore', env: { ...process.env, EXPO_PUBLIC_PREVIEW: '', EXPO_PUBLIC_DATA_URL: '', EXPO_PUBLIC_MEDIA_URL: '', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' } });
const SIZES = [...readFileSync(join(here, 'test/sizes.ts'), 'utf8').matchAll(/\['([^']+)', (\d+), (\d+), '([^']+)'\]/g)].map((m) => ({ name: m[1], width: +m[2], height: +m[3], layout: m[4] }));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => {
  const f = join(dist, decodeURIComponent(q.url.split('?')[0]));
  const file = extname(f) && existsSync(f) ? f : join(dist, 'index.html');
  r.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }); r.end(readFileSync(file));
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: (process.env.CHROMIUM_ARGS ?? '').split(' ').filter(Boolean) });
if (shots) mkdirSync(shots, { recursive: true });
const wrong = []; let checks = 0;
const say = (ok, words) => { checks += 1; if (!ok) wrong.push(words); };

async function start(size, options = {}) {
  const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, ...options });
  page.on('pageerror', (e) => wrong.push(`${size.name}: the page broke: ${e.message}`));
  await page.goto(url);
  await page.getByLabel('Email').waitFor();
  return page;
}
async function signIn(page) {
  await page.getByLabel('Email').fill('maya@example.com');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('tab', { name: 'Home' }).waitFor();
}
const settle = (page) => page.waitForTimeout(320);

/** Everything a person would see now: what crosses the edge, what lies on the fold, what is too small to touch. */
const look = (page, seam) => page.evaluate((fold) => {
  const W = innerWidth, H = innerHeight, out = { side: document.documentElement.scrollWidth > W, past: [], onFold: [], small: [] };
  const words = (e) => (e.getAttribute('aria-label') || e.textContent || '').slice(0, 40);
  const showing = (e, r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < H && e.checkVisibility({ visibilityProperty: true });
  for (const e of document.querySelectorAll('[role=button],[role=tab],[role=radio],[role=link],input,textarea')) {
    const r = e.getBoundingClientRect();
    if (!showing(e, r)) continue;
    if (r.right > W + 1 || r.left < -1) out.past.push(words(e));
    const box = e.matches('input,textarea') ? e.parentElement.getBoundingClientRect() : r;
    if (box.width < 40 || box.height < 47.5) out.small.push(`${words(e)} ${Math.round(box.width)}x${Math.round(box.height)}`);
    if (fold && r.left < fold - 1 && r.right > fold + 1) out.onFold.push(words(e));
  }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim()) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (!showing(n.parentElement, r)) continue;
      if (getComputedStyle(n.parentElement).textOverflow !== 'ellipsis' && (r.right > W + 1 || r.left < -1)) out.past.push(n.data.slice(0, 40));
      if (fold && r.left < fold - 1 && r.right > fold + 1 && getComputedStyle(n.parentElement).textOverflow !== 'ellipsis') out.onFold.push(n.data.slice(0, 40));
    }
  }
  return out;
}, seam);

const TABS = ['Home', 'Rooms', 'Messages', 'Members', 'You'];
const FIRST = { Home: /^We locked the last location/, Rooms: 'Open Cinematography', Messages: 'Elena Rivera', Members: 'Elena Rivera', You: 'See your profile' };
async function checkSize(size) {
  const page = await start(size);
  const check = async (where) => {
    await settle(page);
    const seam = size.layout === 'two-pane' && size.width < 1100 ? size.width / 2 : 0;
    const l = await look(page, seam); const at = `${size.name} ${size.width}x${size.height}, ${where}`;
    say(!l.side, `${at}: scrolls sideways`); say(!l.past.length, `${at}: past the edge: ${l.past.slice(0, 3).join(' | ')}`);
    say(!l.onFold.length, `${at}: on the fold: ${l.onFold.slice(0, 3).join(' | ')}`); say(!l.small.length, `${at}: too small to touch: ${l.small.slice(0, 3).join(' | ')}`);
    if (shots) await page.screenshot({ path: join(shots, `${size.name.replace(/ /g, '-')}--${where.replace(/ /g, '-')}.png`) });
  };
  await check('sign in');
  say(await page.getByRole('button', { name: 'Email me a code' }).evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight), `${size.name}: the sign-in button isn’t in view`);
  await signIn(page);
  say(await page.getByTestId(`layout-${size.layout}`).count() === 1, `${size.name}: the layout isn’t ${size.layout}`);
  const nav = await page.getByRole('tab', { name: 'Home' }).boundingBox();
  const side = size.layout === 'two-pane' || size.layout === 'short';
  say(side ? nav.x < 84 && nav.y < size.height * 0.6 : nav.y > size.height - 80, `${size.name}: the menu is in the wrong place`);
  for (const tab of TABS) {
    await page.getByRole('tab', { name: tab }).click(); await check(tab.toLowerCase());
    const both = await page.getByTestId('detail-pane').filter({ visible: true }).count() === 1 && await page.getByTestId('list-pane').filter({ visible: true }).count() === 1;
    say(both === (size.layout === 'two-pane'), `${size.name}, ${tab}: ${both ? 'two halves' : 'one half'} showing`);
    await page.getByRole('button', { name: FIRST[tab] }).filter({ visible: true }).first().click(); await check(`${tab.toLowerCase()} open`);
  }
  await page.getByRole('tab', { name: 'Home' }).click();
  await page.close();
}
/** A few windows at a time: quick, without crowding the machine so much that a slow page looks broken. */
async function several(jobs, atOnce = 5) { const left = [...jobs]; await Promise.all(Array.from({ length: atOnce }, async () => { for (let job = left.shift(); job; job = left.shift()) await job(); })); }

// Folding, opening and turning while someone is in the middle of something.
const at = async (page, width, height) => { await page.setViewportSize({ width, height }); await settle(page); };
async function folding() {
  const page = await start({ name: 'Folding', width: 382, height: 580 }); await signIn(page);
  await page.getByRole('tab', { name: 'Messages' }).click(); await settle(page);
  await page.getByRole('button', { name: 'Marcus Reed' }).filter({ visible: true }).first().click();
  const box = page.getByLabel('Write to Marcus').filter({ visible: true });
  await box.fill('I’ll bring it back with'); await box.evaluate((e) => { e.dataset.mark = 'same'; e.setSelectionRange(5, 5); });
  for (const [w, h] of [[951, 585], [669, 867], [382, 580], [594, 368], [816, 616], [382, 580]]) {
    await at(page, w, h);
    say(await box.count() === 1 && await box.inputValue() === 'I’ll bring it back with', `Folding to ${w}x${h}: the half-typed message is gone`);
    say(await box.evaluate((e) => e.dataset.mark === 'same' && document.activeElement === e && e.selectionStart === 5), `Folding to ${w}x${h}: the box was rebuilt or the cursor moved`);
  }
  await page.getByRole('tab', { name: 'Members' }).click(); await settle(page);
  const card = (name) => page.getByRole('button', { name, exact: false }).filter({ visible: true }).first();
  await page.getByRole('tab', { name: 'Home' }).click(); await settle(page);
  const list = page.getByTestId('list-pane').filter({ visible: true });
  await list.hover(); await page.mouse.wheel(0, 1700); await settle(page);
  // The post being read (its name is in the upper half) must still be in view after every fold.
  const names = () => list.evaluate((pane) => { const p = pane.getBoundingClientRect(); return [...pane.querySelectorAll('[aria-label*=","][role=button]')].filter((e) => !/^(Love|Applause|Insight|Comments)/.test(e.ariaLabel)).filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > p.top && r.top < p.bottom; }).map((e) => e.ariaLabel); });
  await page.evaluate(() => { const e = [...document.querySelectorAll('[aria-label^="Lena Cho"]')].find((x) => x.checkVisibility()); e.scrollIntoView({ block: 'start' }); }); await settle(page);
  const before = (await names())[0] ?? '';
  say(before.startsWith('Lena'), `Folding: the feed didn’t scroll (${before})`);
  for (const [w, h] of [[951, 585], [669, 867], [382, 580]]) { await at(page, w, h); const now = await names(); say(now.includes(before), `Folding to ${w}x${h}: the feed left ${before} for ${now[0]}`); }
  await page.getByRole('button', { name: /^We locked the last location/ }).filter({ visible: true }).first().click(); await settle(page);
  const chosen = await page.getByTestId('detail-pane').filter({ visible: true }).getByRole('button').nth(1).getAttribute('aria-label');
  await at(page, 951, 585); await at(page, 382, 580);
  say(await page.getByTestId('detail-pane').filter({ visible: true }).getByRole('button').nth(1).getAttribute('aria-label') === chosen, 'Folding: the open post changed');
  await card('Back').click(); await settle(page);
  { const now = await names(); say(now.includes(chosen), `Going back from ${chosen} lost the place in the feed: ${now[0]}`); }
  await page.close();
}
// The keyboard takes half the window: same width, less height, while a box has the cursor. That is not a fold.
async function keyboard() {
  const page = await start({ name: 'Keyboard', width: 816, height: 616 }); await signIn(page);
  await page.getByRole('tab', { name: 'Messages' }).click(); await settle(page);
  await page.getByLabel('Write to Elena').filter({ visible: true }).click();
  await at(page, 816, 330);
  say(await page.getByTestId('layout-two-pane').count() === 1, 'The keyboard changed the layout');
  await page.close();
}
// Large text: the reader's own browser size, 1.6 times. Nothing cut off, nothing past the edge.
const LARGE = SIZES.filter((s) => ['Duo closed', 'Duo open wide', 'Android phone', 'Fold open tall', 'iPhone sideways'].includes(s.name));
async function largeText(size) {
  const page = await start(size); await page.addStyleTag({ content: 'html{font-size:25.6px}' }); await at(page, size.width + 1, size.height); await at(page, size.width, size.height);
  await signIn(page);
  for (const tab of TABS) {
    await page.getByRole('tab', { name: tab }).click(); await settle(page);
    const l = await look(page, 0); say(!l.side && !l.past.length, `Large text, ${size.name}, ${tab}: past the edge: ${l.past.slice(0, 3).join(' | ')}`);
    if (shots) await page.screenshot({ path: join(shots, `large-text-${size.name.replace(/ /g, '-')}--${tab.toLowerCase()}.png`) });
  }
  await page.close();
}
// Less motion: the second half is simply there.
async function lessMotion() {
  const page = await start({ name: 'Less motion', width: 382, height: 580 }, { reducedMotion: 'reduce' }); await signIn(page);
  await page.setViewportSize({ width: 951, height: 585 }); await page.waitForTimeout(40);
  say(await page.getByTestId('detail-pane').filter({ visible: true }).evaluate((e) => getComputedStyle(e).opacity) === '1', 'Less motion: the second half still fades in');
  await page.close();
}
await several([...SIZES.map((size) => () => checkSize(size)), folding, keyboard, lessMotion, ...LARGE.map((size) => () => largeText(size))].map((job) => async () => { try { await job(); } catch (e) { wrong.push(`Stopped: ${e.message.slice(0, 300)}`); } }));
await browser.close(); server.close();
const report = `${SIZES.length} sizes, ${checks} checks, ${wrong.length} wrong`;
if (shots) writeFileSync(join(shots, 'result.txt'), [report, ...wrong].join('\n'));
console.log([report, ...wrong].join('\n'));
process.exit(wrong.length ? 1 : 0);
