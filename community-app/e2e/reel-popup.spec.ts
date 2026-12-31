/**
 * Demo reels in a pop-up card (REEL-001, reel_popup) in a real browser, on preview data. The card is measured at the
 * owner's device list (R-006): regular phones, the closed and open iPhone Duo and Galaxy Fold, tablets and a computer.
 * The video site is answered here, so no test ever reaches it. With SHOTS=<dir> it also saves reel-<size>.png
 * and gallery-<size>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const PLAYER = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ';
const SIZES = [
  { name: 'galaxy-s26', width: 360, height: 780 },
  { name: 'iphone-18-pro-max', width: 440, height: 956 },
  { name: 'phone-sideways', width: 780, height: 360 },
  { name: 'duo-closed', width: 382, height: 580 },
  { name: 'duo-closed-sideways', width: 594, height: 368 },
  { name: 'duo-open', width: 951, height: 585 },
  { name: 'duo-open-upright', width: 669, height: 867 },
  { name: 'fold8-closed', width: 416, height: 657 },
  { name: 'fold8-open', width: 816, height: 616 },
  { name: 'fold8-ultra-open', width: 802, height: 802 },
  { name: 'ipad', width: 1024, height: 1366 },
  { name: 'computer', width: 1280, height: 900 },
];

async function open(page: Page, on: boolean) {
  await page.route(/^https:\/\/(www\.youtube-nocookie\.com|i\.ytimg\.com)\//, (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><body style="margin:0;background:#26313f;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">Video plays here</body>',
  }));
  await page.addInitScript((reelPopup) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { talent: true, reel_popup: reelPopup } }));
    localStorage.setItem('ifc-demo-community-v1', JSON.stringify({ listings: { 'm-theo': {
      listed: true, headline: 'Actor, drama and dark comedy', availability: 'open', availableFrom: null, travel: 'regional', skills: ['Stage combat'],
      reelUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', playingAgeMin: 28, playingAgeMax: 38, unionStatus: null, experience: null, gear: [], dayRate: '', updatedAt: '2026-12-01T12:00:00.000Z',
    } } }));
  }, on);
  await page.goto('/talent');
}

test('switch off: a reel is still a link to its own site, in a new tab', async ({ page }) => {
  await open(page, false);
  const link = page.getByRole('link', { name: /^Reel for / });
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('href', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
});

test('switch on: the reel opens in a card that fits every screen, and closes back to where it was', async ({ page }) => {
  await open(page, true);
  const reel = page.getByRole('button', { name: /^Play the reel: / });
  const card = page.getByRole('dialog', { name: /reel$/ });
  await expect(reel).toBeVisible();
  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await reel.click();
      const player = card.getByTitle('YouTube video player');
      await expect(player).toHaveAttribute('src', `${PLAYER}?autoplay=1`);
      await expect(card.getByRole('link', { name: /Watch on YouTube/ })).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/reel-${name}-${test.info().project.name}.png` });
      // The whole card is on the screen, and the video keeps its 16:9 shape.
      const box = (await card.boundingBox())!;
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(width);
      expect(box.y + box.height, name).toBeLessThanOrEqual(height);
      const video = (await player.boundingBox())!;
      expect(Math.abs(video.width / video.height - 16 / 9), name).toBeLessThan(0.03);
      expect(video.width, name).toBeGreaterThanOrEqual(260);
      // The close button is big enough for a thumb.
      const close = card.getByRole('button', { name: 'Close the reel' });
      const closeBox = (await close.boundingBox())!;
      expect(Math.min(closeBox.width, closeBox.height), name).toBeGreaterThanOrEqual(44);
      await close.click();
      await expect(card).toHaveCount(0);
      await expect(reel).toBeFocused();
    });
  }
});

test('Escape and a click outside close the card, and the video stops with it', async ({ page }) => {
  await open(page, true);
  const reel = page.getByRole('button', { name: /^Play the reel: / });
  await reel.click();
  await expect(page.locator('iframe')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('iframe')).toHaveCount(0);
  await reel.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
});

/** Maya's profile with this many reels, each its own YouTube id, seen in the Studio look. */
async function openGallery(page: Page, count: number, rtl = false) {
  await open(page, true);
  await page.goto('/members/maya-okafor');
  await page.evaluate(async (n) => {
    const path = '/src/core/api/store.ts';
    const { store } = await import(/* @vite-ignore */ path) as { store: { byId(id: string): { portfolio: object }; upsert(m: object): void } };
    const maya = store.byId('m-maya');
    store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': Array.from({ length: n }, (_, i) => ({
      id: `reel-${i + 1}`, values: { video: `https://youtu.be/abcDEF1234${i + 1}`, title: `Reel ${i + 1}`, length: '1:05' },
    })) } });
  }, count);
  await page.reload();
  if (rtl) await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  return page.getByRole('region', { name: 'Featured Work' });
}
/** One finger, down at x, y, across by dx, and up, the way a hand does it: in steps, over about a quarter of a second. */
async function touchSwipe(page: Page, x: number, y: number, dx: number) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: at, y }] });
  await touch('touchStart', x);
  for (let step = 1; step <= 12; step += 1) { await touch('touchMove', x + (dx * step) / 12); await page.waitForTimeout(20); }
  await touch('touchEnd');
  await cdp.detach();
}
/** The card shows reel n of 5: its title, its player and no other, sitting exactly in the card. */
async function showsReel(page: Page, n: number) {
  const card = page.getByRole('dialog', { name: `Reel ${n} (1:05)`, exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByText(new RegExp(`^${n} of 5`))).toBeVisible();
  await expect(card.locator('iframe')).toHaveCount(1);
  await expect(card.locator('iframe')).toHaveAttribute('src', new RegExp(`abcDEF1234${n}.*autoplay=1`));
  await expect.poll(async () => {
    const [cardBox, player] = [(await card.boundingBox())!, (await card.locator('iframe').boundingBox())!];
    return Math.abs(player.x - cardBox.x) < 3 && Math.abs(player.x + player.width - cardBox.x - cardBox.width) < 3;
  }, { message: `reel ${n} is in place` }).toBe(true);
  return card;
}

test('the card moves through all of the member’s reels and fits every screen', async ({ page }) => {
  const work = await openGallery(page, 5);
  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await work.getByRole('button', { name: 'Play the reel: Reel 2' }).click();
      let card = await showsReel(page, 2);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/gallery-${name}-${test.info().project.name}.png` });
      const box = (await card.boundingBox())!;
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(width);
      expect(box.y + box.height, name).toBeLessThanOrEqual(height);
      for (const label of ['Previous video', 'Next video', 'Close the reel']) {
        const button = (await card.getByRole('button', { name: label }).boundingBox())!;
        expect(Math.min(button.width, button.height), `${label}, ${name}`).toBeGreaterThanOrEqual(44);
        expect(button.x + button.width, `${label}, ${name}`).toBeLessThanOrEqual(box.x + box.width);
        expect(button.y + button.height, `${label}, ${name}`).toBeLessThanOrEqual(box.y + box.height);
      }
      await card.getByRole('button', { name: 'Next video' }).click();
      await showsReel(page, 3);
      await page.keyboard.press('ArrowLeft');
      card = await showsReel(page, 2);
      await card.getByRole('button', { name: 'Close the reel' }).click();
      await expect(page.locator('[role=dialog] iframe')).toHaveCount(0);
      await expect(work.getByRole('button', { name: 'Play the reel: Reel 2' })).toBeFocused();
    });
  }
});

test('a swipe that starts on the player itself, which is another site’s page, moves to the next reel and stops the last one', async ({ page, isMobile }) => {
  const work = await openGallery(page, 5);
  await work.getByRole('button', { name: 'Play the reel: Reel 1' }).click();
  let card = await showsReel(page, 1);
  // To the next reel (1), and back (-1): a finger on a phone, a sideways wheel or trackpad on a computer.
  const swipe = async (way: 1 | -1) => {
    const player = (await card.locator('iframe').boundingBox())!;
    const [x, y] = [player.x + player.width * (way > 0 ? 0.85 : 0.15), player.y + player.height / 2];
    if (isMobile) await touchSwipe(page, x, y, -way * player.width * 0.7);
    else { await page.mouse.move(x, y); await page.mouse.wheel(way * player.width * 0.8, 0); }
  };
  await swipe(1);
  card = await showsReel(page, 2);
  await swipe(1);
  card = await showsReel(page, 3);
  await swipe(-1);
  await showsReel(page, 2);
});

test('a swipe on the title, and on the page around the card, moves too', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  const work = await openGallery(page, 5);
  await work.getByRole('button', { name: 'Play the reel: Reel 1' }).click();
  const box = (await (await showsReel(page, 1)).boundingBox())!;
  await touchSwipe(page, box.x + box.width * 0.7, box.y + 30, -160);
  await showsReel(page, 2);
  await touchSwipe(page, 300, box.y + box.height + 80, -160);
  await showsReel(page, 3);
  await touchSwipe(page, 80, box.y + box.height + 80, 160);
  await showsReel(page, 2);
});

test('a phone turned or unfolded with the card open stays on the same reel', async ({ page }) => {
  const work = await openGallery(page, 5);
  await page.setViewportSize({ width: 416, height: 657 });
  await work.getByRole('button', { name: 'Play the reel: Reel 2' }).click();
  await showsReel(page, 2);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await showsReel(page, 4);
  await page.setViewportSize({ width: 816, height: 616 });
  await showsReel(page, 4);
  await page.setViewportSize({ width: 657, height: 416 });
  await showsReel(page, 4);
});

test('on a slow device, Next and Previous still land on the next reel and stay there', async ({ page }) => {
  test.slow();
  const work = await openGallery(page, 5);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height] of [[1024, 1366], [360, 780]] as const) {
    await page.setViewportSize({ width, height });
    await work.getByRole('button', { name: 'Play the reel: Reel 1' }).click();
    await showsReel(page, 1);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    for (const [label, reels] of [['Next video', [2, 3, 4, 5]], ['Previous video', [4, 3]]] as const) {
      for (const n of reels) {
        await page.getByRole('button', { name: label }).click();
        await showsReel(page, n);
        await page.waitForTimeout(500);
        await showsReel(page, n);
      }
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('a long title is all there to read, and the card still fits', async ({ page }) => {
  await openGallery(page, 5);
  const long = 'The Long Night of the Harbor Lights, a feature documentary in three parts: the directors’ cut with the new ending';
  await page.evaluate(async (title) => {
    const path = '/src/core/api/store.ts';
    const { store } = await import(/* @vite-ignore */ path) as { store: { byId(id: string): { portfolio: object }; upsert(m: object): void } };
    const maya = store.byId('m-maya');
    store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': [1, 2].map((n) => ({ id: `reel-${n}`, values: { video: `https://youtu.be/abcDEF1234${n}`, title: `${title} ${n}`, length: '1:05' } })) } });
  }, long);
  await page.reload();
  const work = page.getByRole('region', { name: 'Featured Work' });
  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await work.getByRole('button', { name: `Play the reel: ${long} 1` }).click();
      const card = page.getByRole('dialog', { name: `${long} 1 (1:05)` });
      await expect(card).toBeVisible();
      const box = (await card.boundingBox())!;
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, name).toBeLessThanOrEqual(height);
      expect(await card.getByRole('heading').evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis'), name).toBe(true);
      // The type (here the section's name) is the last line: on the shortest screens it is a scroll away.
      await card.getByText('Demo reel', { exact: true }).scrollIntoViewIfNeeded();
      await expect(card.getByText('Demo reel', { exact: true })).toBeInViewport();
      await expect(card.getByRole('button', { name: 'Next video' })).toBeInViewport();
      await card.getByRole('button', { name: 'Close the reel' }).click();
      await expect(card).toHaveCount(0);
    });
  }
});

test('in a language read right to left, the left arrow goes on', async ({ page }) => {
  const work = await openGallery(page, 5, true);
  await work.getByRole('button', { name: 'Play the reel: Reel 1' }).click();
  await showsReel(page, 1);
  await page.keyboard.press('ArrowLeft');
  await showsReel(page, 2);
  await page.getByRole('button', { name: 'Next video' }).click();
  await showsReel(page, 3);
  await page.keyboard.press('ArrowRight');
  await showsReel(page, 2);
});
