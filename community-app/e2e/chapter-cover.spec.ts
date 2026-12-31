/**
 * The banner on a chapter's page (COVER-001), in a real browser on preview data, at the owner's device list (R-006).
 * The artwork is a stand-in, drawn here in the shape of the New York City banner: 2172 × 724, its lettering from 23.8%
 * to 79% of the width (measured on the real one) and down to 67% of the height. The old frame cut that lettering off at the bottom on a computer.
 * With SHOTS=<dir> it also saves chapter-cover-<size>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const WORDS = { left: 0.238, right: 0.79 };
/** The fixed height the banner had before, at a screen's width: it is never shorter than that, but on phones under 352px. */
const before = (width: number) => (width >= 640 ? 256 : Math.min(176, width / 2));
const SIZES = [
  { name: 'small-phone', width: 320, height: 568 }, { name: 'galaxy-s26', width: 360, height: 780 }, { name: 'iphone-18-pro-max', width: 440, height: 956 },
  { name: 'phone-sideways', width: 780, height: 360 }, { name: 'duo-closed', width: 382, height: 580 }, { name: 'duo-closed-sideways', width: 594, height: 368 },
  { name: 'duo-open', width: 951, height: 585 }, { name: 'duo-open-upright', width: 669, height: 867 }, { name: 'fold8-closed', width: 416, height: 657 },
  { name: 'fold8-open', width: 816, height: 616 }, { name: 'fold8-ultra-open', width: 802, height: 802 }, { name: 'ipad-mini', width: 756, height: 1158 },
  { name: 'ipad', width: 820, height: 1180 }, { name: 'ipad-pro-sideways', width: 1376, height: 1032 }, { name: 'computer', width: 1280, height: 900 },
  { name: 'laptop', width: 1440, height: 813 }, { name: 'wide', width: 1920, height: 1080 },
];
const ART = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="2172" height="724" viewBox="0 0 2172 724"><rect width="2172" height="724" fill="#1d3a55"/>
<rect x="0" y="0" width="60" height="724" fill="#c33"/><rect x="2112" y="0" width="60" height="724" fill="#c33"/><rect x="0" y="664" width="2172" height="60" fill="#3a3"/>
<rect x="500" y="80" width="1237" height="405" fill="none" stroke="#e9cf86" stroke-width="14"/><text x="1118" y="330" text-anchor="middle" font-family="sans-serif" font-size="190" fill="#e9cf86">Sample City</text></svg>`)}`;

async function start(page: Page, account: string) {
  await page.addInitScript((id) => {
    if (localStorage.getItem('e2e-ready')) return;
    localStorage.setItem('e2e-ready', '1');
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { chapters: true } }));
  }, account);
}
/** A sample chapter's page, open to members, with the stand-in artwork (or none). */
async function openChapter(page: Page, withArt: boolean) {
  await page.goto('/chapters/chicago');
  await page.evaluate(async (src) => {
    const chapters = '/src/core/chapters/mockChapters.ts';
    const api = '/src/core/api/mockApi.ts';
    const m = await import(/* @vite-ignore */ chapters) as { openDemoChapters(): void; setChapterCover(v: unknown, id: string, p: object): Promise<{ ok: boolean }> };
    const { buildViewer } = await import(/* @vite-ignore */ api) as { buildViewer(id: string): unknown };
    m.openDemoChapters();
    if (src && !(await m.setChapterCover(buildViewer('m-joseph'), 'chapter-chi', { src, focusX: 50, focusY: 0, zoom: 1 })).ok) throw new Error('cover not saved');
  }, withArt ? ART : '');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Chicago' })).toBeVisible();
}
/** How much of the picture its frame shows, measured on the page. */
const shown = (page: Page) => page.locator('#main img[src^="data:image/svg"]').evaluate(async (img: HTMLImageElement) => {
  await img.decode();
  const box = img.getBoundingClientRect();
  const frame = img.closest('.overflow-hidden')!.getBoundingClientRect();
  const scale = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
  return { top: frame.top, room: frame.width, height: frame.height, across: frame.width / (img.naturalWidth * scale), down: frame.height / (img.naturalHeight * scale) };
});

test('the whole height of the artwork and all its lettering show on every screen, never shorter than before', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, 'member');
  await openChapter(page, true);
  for (const { name, width, height } of SIZES) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => scrollTo(0, 0));
      const s = await shown(page);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/chapter-cover-${name}-${test.info().project.name}.png` });
      expect.soft(s.down, `${name}: top to bottom`).toBeGreaterThan(0.99);
      // The sides are trimmed only where 3 to 1 would be shorter than before.
      if (s.room >= 3 * before(width)) expect.soft(s.across, `${name}: side to side`).toBeGreaterThan(0.99);
      expect.soft(0.5 - s.across / 2, `${name}: first letter`).toBeLessThan(WORDS.left);
      expect.soft(0.5 + s.across / 2, `${name}: last letter`).toBeGreaterThan(WORDS.right);
      expect.soft(s.height, `${name}: not shorter than before`).toBeGreaterThanOrEqual(before(width) - 1);
      expect.soft(s.height, `${name}: upper limit`).toBeLessThanOrEqual(449);
      // The chapter's name is on the first screen, except on a phone held sideways. Measured from the banner down, under the
      // page's own 80px header, because the preview's sample-data strip isn't on the site.
      if (height > 500) {
        const title = (await page.getByRole('heading', { level: 1, name: 'Chicago' }).boundingBox())!;
        expect.soft(80 + title.y + title.height - s.top, `${name}: name in view`).toBeLessThanOrEqual(height);
      }
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(1);
    });
  }
});

test('Change cover previews that shape and says the best size', async ({ page }) => {
  await start(page, 'admin');
  await openChapter(page, true);
  await page.getByRole('button', { name: /^Change cover/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Change banner' });
  await expect(dialog.getByText(/^Best size: 2400 × 800 pixels/)).toBeVisible();
  const preview = (await dialog.locator('img').boundingBox())!;
  expect(preview.width / preview.height).toBeCloseTo(3, 1);
  if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/chapter-cover-dialog-${test.info().project.name}.png` });
});

test('a chapter with no picture is as it was: the shorter drawn banner, or none with the consistent layout on', async ({ page }) => {
  const frame = page.locator('#main .ifc-hero-placeholder');
  await start(page, 'member');
  await openChapter(page, false);
  expect((await frame.boundingBox())!.height).toBe(test.info().project.name === 'phone' ? 176 : 256);
  await page.evaluate(() => localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { chapters: true, mobile_layout_v2: true } })));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Chicago' })).toBeVisible();
  await expect(frame).toHaveCount(1);
  await expect(frame).toBeHidden();
});
