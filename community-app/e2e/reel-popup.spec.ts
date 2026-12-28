/**
 * Demo reels in a pop-up card (REEL-001, reel_popup) in a real browser, on preview data. The card is measured at the
 * owner's device list (R-006): regular phones, the closed and open iPhone Duo and Galaxy Fold, tablets and a computer.
 * The video site is answered here, so no test ever reaches it. With SHOTS=<dir> it also saves reel-<size>.png.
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
