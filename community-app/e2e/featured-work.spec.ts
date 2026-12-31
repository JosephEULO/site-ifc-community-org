/**
 * Featured Work with two videos side by side, and the reel form that fills itself in (REEL-002), in a real browser on
 * preview data, at the owner's device list (R-006). YouTube is answered here, so no test ever reaches it.
 * With SHOTS=<dir> it also saves featured-<count>-<size>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const SIZES = [
  { name: 'galaxy-s26', width: 360, height: 780 }, { name: 'iphone-18-pro-max', width: 440, height: 956 }, { name: 'phone-sideways', width: 780, height: 360 },
  { name: 'duo-closed', width: 382, height: 580 }, { name: 'duo-closed-sideways', width: 594, height: 368 }, { name: 'duo-open', width: 951, height: 585 },
  { name: 'duo-open-upright', width: 669, height: 867 }, { name: 'fold8-closed', width: 416, height: 657 }, { name: 'fold8-open', width: 816, height: 616 },
  { name: 'fold8-ultra-open', width: 802, height: 802 }, { name: 'ipad', width: 1024, height: 1366 }, { name: 'computer', width: 1280, height: 900 },
];

/** A stand-in for YouTube's player: once the page says it is listening, it tells the video's length, as the real one does. */
const PLAYER = `<!doctype html><body style="margin:0;background:#26313f;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">Video plays here
<script>addEventListener('message', (e) => { if (String(e.data).includes('listening')) e.source.postMessage(JSON.stringify({ event: 'infoDelivery', info: { duration: 65.4 } }), e.origin); });</script></body>`;

async function start(page: Page, modules: Record<string, boolean> = {}) {
  await page.route(/^https:\/\/(www\.youtube-nocookie\.com|i\.ytimg\.com)\//, (route) => route.fulfill({ contentType: 'text/html', body: PLAYER }));
  await page.addInitScript((mods) => {
    if (localStorage.getItem('e2e-ready')) return;
    localStorage.setItem('e2e-ready', '1');
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
}
/** Maya's profile (the signed-in member) with this many sample reels. */
async function withReels(page: Page, count: number) {
  await page.goto('/members/maya-okafor');
  await page.evaluate(async (n) => {
    const path = '/src/core/api/store.ts';
    const { store } = await import(/* @vite-ignore */ path) as { store: { byId(id: string): { portfolio: object }; upsert(m: object): void } };
    const maya = store.byId('m-maya');
    store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': Array.from({ length: n }, (_, i) => ({
      id: `reel-${i}`, values: { video: 'https://youtu.be/abcDEF12345', title: i % 2 ? 'Short one' : 'A longer sample title that needs more than one line', length: '7:18', ...(i % 2 ? { kind: 'Fight scenes, sword work and close combat' } : {}) },
    })) } });
  }, count);
  await page.reload();
  const card = page.getByRole('region', { name: 'Featured Work' });
  await expect(card).toBeVisible();
  return card;
}

test('Featured Work: the words are under each video, two fit side by side when there is room, and nothing runs off the screen', async ({ page }) => {
  await start(page, { video_types: true });
  for (const count of [1, 2, 3]) {
    const card = await withReels(page, count);
    for (const { name, width, height } of SIZES) {
      await test.step(`${count} on ${name}`, async () => {
        await page.setViewportSize({ width, height });
        const items = card.getByRole('listitem');
        await expect(items).toHaveCount(2); // one video: the second place is the owner's "Add a second video"
        if (SHOTS) { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${SHOTS}/featured-${count}-${name}-${test.info().project.name}.png` }); }
        const first = (await items.nth(0).boundingBox())!;
        const second = (await items.nth(1).boundingBox())!;
        const inside = (await card.locator('ul').boundingBox())!.width;
        if (inside >= 448) { expect(Math.abs(first.y - second.y), name).toBeLessThan(1); expect(second.x, name).toBeGreaterThanOrEqual(first.x + first.width); }
        else expect(second.y, name).toBeGreaterThanOrEqual(first.y + first.height);
        for (let i = 0; i < Math.min(count, 2); i++) {
          const video = (await items.nth(i).locator('iframe').boundingBox())!;
          const title = (await items.nth(i).getByRole('heading').boundingBox())!;
          expect(title.y, name).toBeGreaterThanOrEqual(video.y + video.height);
          await expect(items.nth(i).getByRole('heading')).toContainText('(7:18)');
          await expect(items.nth(i).getByText(i ? 'Fight scenes, sword work and close comba' : 'Demo reel', { exact: true })).toBeVisible();
          expect(video.width, name).toBeGreaterThanOrEqual(210);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(1);
      });
    }
    const dots = card.getByRole('button', { name: /^Videos, page/ });
    await expect(dots).toHaveCount(count > 2 ? 2 : 0);
    if (count > 2) {
      const dot = (await dots.nth(1).boundingBox())!;
      expect(Math.min(dot.width, dot.height)).toBeGreaterThanOrEqual(44);
      await dots.nth(1).click();
      await expect(card.getByRole('listitem')).toHaveCount(1);
    }
  }
});

test('the reel form fills in the title, then the length its player tells', async ({ page }) => {
  await start(page, { video_autofill: true });
  await page.goto('/me/edit');
  await page.getByRole('button', { name: 'Add to demo reel' }).click();
  const box = (label: string) => page.getByRole('textbox', { name: new RegExp(`^${label}.*Demo reel item 2$`) });
  await box('Video link').fill('https://youtu.be/abcDEF12345?si=share');
  await expect(box('Title')).toHaveValue('Sample YouTube video');
  await expect(box('Length')).toHaveValue('1:05');
  const player = (await page.getByTitle(/^Video preview/).boundingBox())!;
  expect(player.height).toBeGreaterThanOrEqual(200);
  expect(player.width).toBeGreaterThanOrEqual(200);
  await box('Title').fill('My own title');
  await box('Video link').fill('https://vimeo.com/123456789');
  await expect(box('Length')).toHaveValue('1:35');
  await expect(box('Title')).toHaveValue('My own title');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reel-form-${test.info().project.name}.png` });
});

test('a member picks what a video is, or writes it, and their profile says so', async ({ page }) => {
  await start(page, { video_types: true });
  await page.goto('/me/edit');
  const menu = page.getByRole('combobox', { name: /^Type of video.*Demo reel item 1$/ });
  const own = page.getByRole('textbox', { name: /^Your own words.*Demo reel item 1$/ });
  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await menu.selectOption('Edit reel');
      await expect(own).toHaveCount(0);
      await menu.selectOption('Write your own…');
      await own.fill('Fight scenes');
      for (const box of [await menu.boundingBox(), await own.boundingBox()]) { expect(box!.width, name).toBeGreaterThanOrEqual(200); expect(box!.height, name).toBeGreaterThanOrEqual(40); }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(1);
      if (SHOTS) { await menu.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/reel-type-${name}-${test.info().project.name}.png` }); }
    });
  }
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.waitForURL(/\/members\//);
  await expect(page.getByRole('region', { name: 'Featured Work' }).getByText('Fight scenes', { exact: true })).toBeVisible();
});
