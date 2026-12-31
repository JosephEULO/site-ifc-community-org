/**
 * The phone side menu's More tab and the waiting chat bubbles share the right edge (SIDEMENU-002; review of SIDEMENU-001,
 * Dec 30, 2026: on short screens the tab lay over the bubbles, so a tap on a waiting chat opened the menu). Real taps on
 * preview data (made-up people), at the closed and open iPhone Duo, Samsung Fold and ordinary phone sizes, with as many
 * bubbles as a phone shows (four).
 */
import { expect, test, type Page } from '@playwright/test';

const PEOPLE = ['m-theo', 'm-rosa', 'm-luis', 'm-june'];
const ON = { messages: true, docked_desktop_chat: true, messenger_chat_heads: true, mobile_layout_v2: true };
const SIZES = [
  { name: 'iPhone Duo closed, sideways', width: 594, height: 368 },
  { name: 'iPhone Duo closed, upright', width: 382, height: 580 },
  { name: 'iPhone Duo open, sideways', width: 951, height: 585 },
  { name: 'iPhone Duo open, upright', width: 669, height: 867 },
  { name: 'Samsung Fold closed', width: 416, height: 657 },
  { name: 'Samsung Fold open', width: 816, height: 616 },
  { name: 'Samsung Fold Ultra open', width: 802, height: 802 },
  { name: 'iPhone in Safari', width: 390, height: 664 },
  { name: 'small iPhone in Safari', width: 375, height: 553 },
  { name: 'Galaxy', width: 360, height: 780 },
  { name: 'iPhone 18 Pro Max', width: 440, height: 956 },
];

/** Signs in as the sample member with `count` chats waiting, newest first in PEOPLE's order. */
async function openWithWaiting(page: Page, count: number) {
  await page.addInitScript(([mods, people]) => {
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (localStorage.getItem('ifc-demo-collab-v1')) return;
    localStorage.setItem('ifc-demo-collab-v1', JSON.stringify({
      conversations: people.map((id, i) => ({ id: `conv-${id}`, pair: ['m-maya', id], createdAt: at(600), lastMessageAt: at(5 + i), read: { 'm-maya': at(300), [id]: at(5 + i) }, archived: {} })),
      messages: people.map((id, i) => ({ id: `dm-${id}`, conversationId: `conv-${id}`, senderId: id, body: 'Are you free on Saturday?', createdAt: at(5 + i) })),
    }));
  }, [ON, PEOPLE.slice(0, count)] as const);
  await page.goto('/connections');
  await expect(bubbles(page)).toHaveCount(count);
  await expect(tab(page)).toBeVisible();
}
const rail = (page: Page) => page.getByRole('navigation', { name: 'Recent chats' });
const bubbles = (page: Page) => rail(page).getByRole('button', { name: /^Open chat with/ });
const tab = (page: Page) => page.locator('[data-side-menu-tab]');
const menu = (page: Page) => page.getByRole('dialog', { name: 'More' });

/** Every bubble is on the screen, clear of the top bar and the tab bar, and outside the More tab's whole 44 x 88 tap area. */
async function expectClear(page: Page) {
  const at = await page.evaluate(() => {
    const box = (e: Element) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
    const t = box(document.querySelector('[data-side-menu-tab]')!);
    return {
      tab: { ...t, left: t.left - 12 },
      header: box(document.querySelector('header')!).bottom - box(document.querySelector('header')!).top,
      bar: box(document.querySelector('nav[aria-label="Main tabs"]')!).top,
      bubbles: [...document.querySelectorAll('nav[aria-label="Recent chats"] button')].filter((b) => (b as HTMLElement).offsetParent !== null || b.getClientRects().length).map(box),
    };
  });
  // The top bar sticks to the top once the page scrolls, so the tab only has to clear its height.
  expect(at.tab.top, 'the tab is below the top bar').toBeGreaterThanOrEqual(at.header);
  for (const [i, b] of at.bubbles.entries()) {
    expect(b.top, `bubble ${i + 1} is below the top bar`).toBeGreaterThanOrEqual(at.header);
    expect(b.left, `bubble ${i + 1} is on the screen`).toBeGreaterThanOrEqual(0);
    expect(b.bottom, `bubble ${i + 1} is above the tab bar`).toBeLessThanOrEqual(at.bar);
    const apart = b.top >= at.tab.bottom || b.bottom <= at.tab.top || b.right <= at.tab.left || b.left >= at.tab.right;
    expect(apart, `bubble ${i + 1} is clear of the More tab`).toBe(true);
  }
  return at.bubbles.length;
}

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'phone', 'the sizes are set here; once is enough'); });

for (const size of SIZES) {
  test.describe(`${size.name}, ${size.width} x ${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, actionTimeout: 5_000 });

    test('two waiting chats: each opens with a tap, and the More tab still opens the menu', async ({ page }) => {
      await openWithWaiting(page, 2);
      expect(await expectClear(page)).toBe(2);
      // Each bubble answers on its edges too, not only in its middle.
      for (const i of [1, 0]) {
        const box = (await bubbles(page).nth(i).boundingBox())!;
        for (const [x, y] of [[box.width / 2, 4], [box.width - 4, box.height / 2], [box.width / 2, box.height - 8]] as const) {
          const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.getAttribute('aria-label') ?? '', [box.x + x, box.y + y] as const);
          expect(hit, `bubble ${i + 1} at ${x}, ${y}`).toMatch(/^Open chat with/);
        }
      }
      const name = (await bubbles(page).nth(1).getAttribute('title'))!;
      await bubbles(page).nth(1).tap();
      await expect(page.getByRole('region', { name: `Chat with ${name}` })).toBeVisible();
      await expect(menu(page)).toHaveCount(0);
      // With that chat open, whatever still waits beside it is clear of the tab as well.
      expect(await expectClear(page)).toBe(1);
      await tab(page).tap();
      await expect(menu(page)).toBeVisible();
    });

    test('four waiting chats: all of them clear the More tab', async ({ page }) => {
      await openWithWaiting(page, 4);
      expect(await expectClear(page)).toBe(4);
    });

    test('a chat open and three waiting: none is under the More tab', async ({ page }) => {
      await openWithWaiting(page, 4);
      await bubbles(page).nth(0).tap();
      await expect(page.getByRole('region', { name: /^Chat with/ })).toBeVisible();
      expect(await expectClear(page)).toBeGreaterThanOrEqual(1);
    });
  });
}

const middle = async (page: Page) => { const box = (await tab(page).boundingBox())!; return Math.round(box.y + box.height / 2); };

test('the More tab stays in the middle of the edge while nothing reaches it', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 956 });
  await openWithWaiting(page, 2);
  expect(await middle(page)).toBe(478);
});

test('on the closed iPhone Duo it stays in the middle with no chat waiting', async ({ page }) => {
  await page.setViewportSize({ width: 382, height: 580 });
  await openWithWaiting(page, 0);
  expect(await middle(page)).toBe(290);
});

test('on the closed iPhone Duo two waiting chats move it up only as far as they need', async ({ page }) => {
  await page.setViewportSize({ width: 382, height: 580 });
  await openWithWaiting(page, 2);
  expect(await middle(page)).toBeGreaterThanOrEqual(255);
  await expectClear(page);
});
