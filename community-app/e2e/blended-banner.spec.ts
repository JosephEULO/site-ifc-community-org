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

/**
 * ⋯ stays beside Share, on the same line (owner, Dec 31, 2026: "the ... in the circle should always be next to the share
 * button on the same line"). On a phone Share is inside ⋯, so ⋯ stays beside the last button there. Every kind of
 * profile the buttons differ on, in every language that is live, from a small phone to a wide computer.
 */
const ROWS = {
  'your own': [],
  'a stranger': [],
  'a request you sent': [{ id: 'conn-x', requesterId: 'm-maya', addresseeId: 'm-amara', status: 'pending', createdAt: AT }],
  'a request to answer': [{ id: 'conn-x', requesterId: 'm-amara', addresseeId: 'm-maya', status: 'pending', createdAt: AT }],
  'a connection': [{ id: 'conn-x', requesterId: 'm-amara', addresseeId: 'm-maya', status: 'accepted', createdAt: AT, respondedAt: AT }],
};
for (const [who, rows] of Object.entries(ROWS)) {
  for (const lang of ['en', 'es', 'fr', 'pt']) {
    test(`⋯ sits right beside Share: ${who}, ${lang}`, async ({ page }) => {
      await page.addInitScript((r) => {
        localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
        localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { profile_banner_v2: true, profile_banner_blend: true, badges: true, onboarding: true, short_referral_links: true } }));
        // Every member may invite friends, so your own row has its gold button.
        localStorage.setItem('ifc-demo-billing-v1', JSON.stringify({ settings: { graceDays: 7, referralLinksFor: 'everyone', referralRewardKind: 'credit', referralRewardCents: 999, referralWindowDays: 30 } }));
        localStorage.setItem('ifc-demo-connections-v1', JSON.stringify({ rows: r, sends: [] }));
        // Amara takes messages from everyone, so a stranger's row has all its buttons: the widest it gets.
        localStorage.setItem('ifc-demo-settings-v1', JSON.stringify({ state: { byMember: { 'm-amara': { privacy: { whoCanMessage: 'everyone' } } } }, version: 0 }));
      }, rows);
      await page.goto(who === 'your own' ? '/members/maya-okafor' : '/members/amara-lin');
      const row = page.locator('[data-banner-actions]');
      const menu = row.locator('button[aria-haspopup="menu"]');
      await expect(menu).toBeVisible();
      // Wait for the whole row: Invite friends on your own; Connect, Pending, Accept or Connected, then Message, on theirs.
      await expect(row.locator('button', { hasText: who === 'your own' ? 'Invite friends' : 'Amara Lin' })).toBeVisible();
      await page.evaluate(async (code) => {
        const path = '/src/core/i18n/index.ts';
        const { showLanguage } = await import(/* @vite-ignore */ path) as { showLanguage(c: string): Promise<string> };
        await showLanguage(code);
      }, lang);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      const phoneProject = test.info().project.name === 'phone';
      for (const width of phoneProject ? [320, 344, 360, 390, 430] : [640, 653, 720, 768, 834, 1024, 1100, 1180, 1280, 1440, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        const share = row.locator('[data-banner-share]');
        await expect(share, `${width}px: Share is ${width < 640 ? 'in ⋯' : 'a button'}`).toHaveCount(width < 640 ? 0 : 1);
        if (SHOTS) await row.locator('xpath=ancestor::section[1]').screenshot({ path: `${SHOTS}/menu-${who.replaceAll(' ', '-')}-${lang}-${width}.png` });
        const dots = (await menu.boundingBox())!;
        const frame = (await page.locator('[data-profile-banner]').boundingBox())!;
        // The button just before ⋯: Share, or the last button on a phone.
        const beside = (await (width < 640 ? row.locator('button').nth(-2) : share).boundingBox())!;
        expect(Math.abs((dots.y + dots.height / 2) - (beside.y + beside.height / 2)), `${width}px: on the same line`).toBeLessThanOrEqual(1);
        expect(dots.x - (beside.x + beside.width), `${width}px: right beside it`).toBeGreaterThanOrEqual(0);
        expect(dots.x - (beside.x + beside.width), `${width}px: right beside it`).toBeLessThanOrEqual(12);
        expect(dots.x + dots.width, `${width}px: inside the banner`).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
        // From 640px there is room for all of them, so another member's row reads like your own: one line.
        if (width >= 640) {
          const middles = await row.locator('button').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return r.y + r.height / 2; }));
          expect(Math.max(...middles) - Math.min(...middles), `${width}px: one line`).toBeLessThanOrEqual(1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}px: nothing runs off the side`).toBe(true);
      }
    });
  }
}

/** The banner and Featured Work's two videos (REEL-002) share one profile, so they are looked at together. */
test('with two videos in Featured Work: both fit, one under the other, at every width', async ({ page }) => {
  await page.route(/^https:\/\/(www\.youtube-nocookie\.com|i\.ytimg\.com)\//, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Video</title>' }));
  await open(page, 390, 'member');
  await page.evaluate(async () => {
    const path = '/src/core/api/store.ts';
    const { store } = await import(/* @vite-ignore */ path) as { store: { byId(id: string): { portfolio: object; roles: { roleId: string; rank: number }[] }; upsert(m: object): void } };
    const amara = store.byId('m-amara');
    // Writers have no demo reel section, so Amara also shoots here.
    store.upsert({ ...amara, roles: [...amara.roles, { roleId: 'cinematographer', rank: 3 }], portfolio: { ...amara.portfolio, 'demo-reel': [0, 1].map((i) => ({
      id: `reel-${i}`, values: { video: 'https://youtu.be/abcDEF12345', title: `Sample reel ${i + 1}`, length: '1:05' },
    })) } });
  });
  await page.reload();
  const b = banner(page);
  const work = page.getByRole('region', { name: 'Featured Work' });
  await expect(b.locator('[data-banner-connections]')).toContainText('connections');
  await expect(b.locator('[data-laurel]').first()).toBeVisible();
  await expect(work.getByRole('listitem')).toHaveCount(2);
  for (const width of [320, 344, 390, 653, 720, 834, 1024, 1280, 1600]) {
    if (test.info().project.name === 'phone' && width >= 640) continue;
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await expect(b).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/banner-and-featured-work-${width}.png`, fullPage: true });
      const top = (await b.boundingBox())!;
      const card = (await work.boundingBox())!;
      expect(card.y, `${width}: Featured Work starts under the banner`).toBeGreaterThanOrEqual(top.y + top.height);
      expect(card.x, `${width}: the card starts on screen`).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width, `${width}: the card ends on screen`).toBeLessThanOrEqual(width + 0.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}: nothing runs off the side`).toBe(true);
    });
  }
});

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
