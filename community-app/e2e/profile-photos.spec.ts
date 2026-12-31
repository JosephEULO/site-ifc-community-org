/**
 * Photos on profiles (kit feature profile_photos, PHOTOS-001) in a real browser, on preview data, at the widths members hold:
 * small phones, a closed and an open foldable, a tablet and computers. Nothing runs off the side, the viewer's photo and its
 * details never overlap, and a photo with location data in its file loses it before it leaves the page.
 * With SHOTS=<dir> it also saves screenshots as profile-photos-<what>-<width>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const WIDTHS = [320, 344, 390, 653, 720, 834, 1024, 1280, 1600];

async function open(page: Page, width: number, accountId: string, on = true, height = 900) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ id, modules }) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules }));
  }, { id: accountId, modules: { profile_photos: on, profile_banner_v2: true, profile_banner_blend: true } });
  await page.goto('/members/maya-okafor');
  await expect(page.getByRole('heading', { level: 1, name: /Maya Okafor/ })).toBeVisible();
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const section = (page: Page, view: 'preview' | 'all' = 'preview') => page.locator(`[data-profile-photos=${view}]`);
const viewer = (page: Page) => page.locator('[data-photo-viewer]');
interface Box { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;

for (const width of WIDTHS) {
  test(`${width}px: the section, every photo and the viewer fit`, async ({ page }) => {
    test.skip(test.info().project.name === 'phone' && width >= 640, 'wide screens are checked in the computer project');
    await open(page, width, 'member');
    const card = section(page);
    await expect(card.getByRole('button', { name: /^Open photo/ })).toHaveCount(4);
    expect(await fits(page)).toBe(true);
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/profile-photos-overview-${width}.png` });

    await card.getByRole('button', { name: /^See all/ }).click();
    const all = section(page, 'all');
    await expect(all.getByRole('button', { name: /^Open photo/ })).toHaveCount(7);
    expect(await fits(page)).toBe(true);
    for (const el of await all.getByRole('button').all()) {
      const b = (await el.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(36);
    }
    if (SHOTS) await all.screenshot({ path: `${SHOTS}/profile-photos-all-${width}.png` });

    await all.getByRole('button', { name: /^Open photo/ }).first().click();
    const v = viewer(page);
    const [photo, panel, close] = [v.locator('img').first(), v.getByRole('complementary'), v.getByRole('button', { name: 'Close' })];
    await expect(panel).toBeVisible();
    const boxes = await Promise.all([photo, panel, close].map(async (l) => (await l.boundingBox())!));
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(900.5);
    }
    expect(apart(boxes[0]!, boxes[1]!), 'photo and details').toBe(true);
    expect(boxes[0]!.height, 'the photo keeps most of a phone’s height').toBeGreaterThan(280);
    // On an open foldable the two halves are equal, so the hinge falls between them.
    if (width === 653 || width === 720 || width === 834) expect(Math.abs(boxes[0]!.width - boxes[1]!.width)).toBeLessThanOrEqual(2);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/profile-photos-viewer-${width}.png` });

    await panel.getByRole('button', { name: 'Edit' }).click();
    await expect(panel.getByRole('button', { name: 'Save' })).toBeAttached();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await close.click();

    await all.getByRole('button', { name: 'Add a photo' }).click();
    const d = page.getByRole('dialog', { name: 'Add a photo' });
    await expect(d).toBeVisible();
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/profile-photos-add-${width}.png` });
  });
}

test('a phone on its side: the photo and its details sit beside each other', async ({ page }) => {
  await open(page, 844, 'lab', true, 390);
  await section(page).getByRole('button', { name: /^Open photo/ }).first().click();
  const v = viewer(page);
  const photo = (await v.locator('img').first().boundingBox())!, panel = (await v.getByRole('complementary').boundingBox())!;
  expect(apart(photo, panel)).toBe(true);
  expect(photo.height).toBeGreaterThan(180);
  await expect(v.getByRole('button', { name: 'Report' })).toBeVisible();
});

test('a swipe moves to the next photo', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'touch only');
  await open(page, 390, 'lab');
  await section(page).getByRole('button', { name: /^Open photo/ }).first().click();
  const v = viewer(page);
  await expect(v).toContainText('1 of 6');
  await v.locator('img').first().evaluate((el) => {
    const at = (x: number) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 })];
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: at(300), changedTouches: at(300) }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: at(120) }));
  });
  await expect(v).toContainText('2 of 6');
});

test('a photo’s location data is gone before it leaves the page', async ({ page }) => {
  await open(page, 1024, 'member');
  // A real JPG drawn here, with an Exif block spliced in after its first two bytes, as a phone writes it.
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c33'; g.fillRect(0, 0, 640, 480);
    const jpg = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg'))).arrayBuffer());
    const note = new TextEncoder().encode('Exif\0\0GPS-SECRET-40.7357');
    const block = [0xff, 0xe1, (note.length + 2) >> 8, (note.length + 2) & 255, ...note];
    return [...jpg.slice(0, 2), ...block, ...jpg.slice(2)];
  });
  expect(Buffer.from(bytes).toString('latin1')).toContain('GPS-SECRET');
  await section(page).getByRole('button', { name: 'Add a photo' }).click();
  const d = page.getByRole('dialog', { name: 'Add a photo' });
  await d.locator('input[type=file]').setInputFiles({ name: 'home.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) });
  await d.getByLabel('Description').fill('Red wall test');
  await d.getByRole('button', { name: 'Add photo' }).click();
  await expect(d).toBeHidden({ timeout: 15_000 });
  await section(page).getByRole('button', { name: /^See all/ }).click();
  const added = section(page, 'all').getByRole('button', { name: /Red wall test/ }).locator('img');
  const sent = await added.evaluate(async (img) => { const b = await (await fetch((img as HTMLImageElement).src)).blob(); return { type: b.type, text: await b.text() }; });
  expect(sent.type).toBe('image/webp');
  expect(sent.text).not.toContain('GPS-SECRET');
  expect(sent.text).not.toContain('Exif');
});

test('off: the profile has no Photos section', async ({ page }) => {
  await open(page, 1280, 'member', false);
  await expect(page.locator('[data-profile-photos]')).toHaveCount(0);
});
