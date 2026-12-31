/**
 * The blended member banner (kit feature profile_banner_blend, BANNER-001) in a real browser, on preview data, at the
 * widths members hold: small phones, a closed and an open foldable, a tablet and computers. Nothing runs off the side,
 * the buttons and the badge row stay inside the banner, and the name, the buttons and the link tiles never overlap.
 * With SHOTS=<dir> it also saves screenshots as blended-banner-<who>-<width>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const AT = '2026-12-01T12:00:00.000Z';
/** Amara, connected with everyone in the sample: made-up people only. */
const FRIENDS = ['m-maya', 'm-theo', 'm-rosa', 'm-sam', 'm-dev', 'm-joseph', 'm-june', 'm-luis'];

async function open(page: Page, width: number, accountId: string, on = true) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(({ id, modules, rows }) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules }));
    localStorage.setItem('ifc-demo-connections-v1', JSON.stringify({ rows, sends: [] }));
  }, {
    id: accountId,
    modules: { profile_banner_v2: true, profile_banner_blend: on, badges: true, founding_member_badge: true, screening_film_details: true, short_referral_links: true },
    rows: FRIENDS.map((f, i) => ({ id: `conn-${i}`, requesterId: 'm-amara', addresseeId: f, status: 'accepted', createdAt: AT, respondedAt: AT })),
  });
  await page.goto('/members/amara-lin');
}
const banner = (page: Page) => page.getByRole('region', { name: 'Amara Lin’s profile banner' });

interface Box { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

for (const width of [320, 344, 390, 653, 720, 834, 1024, 1280, 1600]) {
  for (const [who, account] of [['member', 'member'], ['admin', 'admin']] as const) {
    test(`${width}px, seen by a ${who}: everything fits and nothing overlaps`, async ({ page }) => {
      test.skip(test.info().project.name === 'phone' && width >= 640, 'wide screens are checked in the computer project');
      await open(page, width, account);
      const b = banner(page);
      await expect(b.locator('[data-banner-connections]')).toContainText('connections');
      await expect(b.locator('[data-laurel]').first()).toBeVisible();
      if (SHOTS) await b.screenshot({ path: `${SHOTS}/blended-banner-${who}-${width}.png` });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const frame = (await b.boundingBox())!;
      const boxes: [string, Box][] = [];
      const add = async (name: string, selector: string) => {
        for (const [i, el] of (await b.locator(selector).all()).entries()) {
          if (!(await el.isVisible())) continue;
          const box = await el.boundingBox();
          if (box) boxes.push([`${name} ${i}`, box]);
        }
      };
      await add('name', 'h1');
      await add('photo', '[data-page-picture]');
      await add('action', '[data-banner-actions] button');
      await add('connections', '[data-banner-connections]');
      await add('links', 'ul[aria-label="Links"]');
      await add('badge row', '[data-banner-awards]');
      for (const [name, box] of boxes) {
        expect(box.x, `${name} starts inside`).toBeGreaterThanOrEqual(frame.x - 7);
        expect(box.x + box.width, `${name} ends inside`).toBeLessThanOrEqual(frame.x + frame.width + 7);
      }
      for (const [i, [an, a]] of boxes.entries()) for (const [bn, c] of boxes.slice(i + 1)) expect(apart(a, c), `${an} and ${bn}`).toBe(true);
    });
  }
}

test('a visitor sees the card only: no connections, no badge row', async ({ page }) => {
  await open(page, 390, 'visitor');
  await expect(page.getByRole('heading', { level: 1, name: /Amara Lin/ })).toBeVisible();
  await expect(page.locator('[data-banner-connections], [data-banner-awards]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('switch off: the banner is as before', async ({ page }) => {
  await open(page, 1280, 'member', false);
  await expect(banner(page)).toBeVisible();
  await expect(page.locator('[data-blend], [data-banner-connections]')).toHaveCount(0);
});
