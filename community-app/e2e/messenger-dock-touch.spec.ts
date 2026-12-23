/**
 * DOCK-001 (owner, Dec 23, 2026: "On mobile and tablet when this part of messenger is open the interface is
 * unresponsive"): with the phone and tablet layout on, a tap must reach the thing it lands on. A member photo is a link
 * with no box of its own, and its enlarged tap area used to cover the whole chat window. Real taps, on preview data.
 */
import { expect, test, type Page } from '@playwright/test';

const MODULES = ['mobile_layout_v2', 'lounge_chat', 'messages', 'messenger_notifications_help', 'messenger_chat_heads', 'docked_desktop_chat', 'realtime_video', 'online_dots', 'message_member_search'];
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'upright tablet', width: 820, height: 1180 },
  { name: 'sideways tablet', width: 1180, height: 820 },
];

async function openLounge(page: Page, wide: boolean) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: Object.fromEntries(mods.map((m) => [m, true])) }));
  }, MODULES);
  await page.goto('/help');
  await page.getByRole('button', { name: wide ? 'All chats' : /^Open chats/ }).tap();
  const dock = page.getByRole('dialog', { name: 'Lounge' });
  await expect(dock.getByRole('list', { name: /lounge/i }).getByRole('listitem').first()).toBeVisible();
  return dock;
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, actionTimeout: 5_000 });
    test.skip(() => test.info().project.name !== 'phone', 'sizes are set here; once is enough');

    test('the Lounge window answers taps: write, send, change tabs, minimise', async ({ page }) => {
      const dock = await openLounge(page, size.width >= 1024);
      const box = dock.getByPlaceholder('Say something to the community');
      await box.tap();
      await box.fill('Tapping works');
      await dock.getByRole('button', { name: 'Send' }).tap();
      await expect(dock.getByText('Tapping works')).toBeVisible();
      for (const tab of [/Messages/, /Notifications/, /Lounge/]) {
        await page.locator('[data-chat-dock]').getByRole('tab', { name: tab }).tap();
        await expect(page.locator('[data-chat-dock]').getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      }
      await expect(page).toHaveURL(/\/help$/); // no tap was taken by a member photo
      await page.locator('[data-chat-dock]').getByRole('button', { name: 'Minimise the chat' }).tap();
      await expect(page.locator('[data-chat-dock] [role="dialog"]')).toHaveCount(0);
    });

    test('a photo still opens the member, and its tap area stays its own size', async ({ page }) => {
      const dock = await openLounge(page, size.width >= 1024);
      const photo = dock.locator('a.contents > :first-child').last();
      await photo.scrollIntoViewIfNeeded();
      const area = await photo.evaluate((el) => { const s = getComputedStyle(el, '::after'); return [parseFloat(s.width), parseFloat(s.height)]; });
      expect(area).toEqual([44, 44]);
      await photo.tap();
      await expect(page).toHaveURL(/\/members\//);
    });
  });
}
