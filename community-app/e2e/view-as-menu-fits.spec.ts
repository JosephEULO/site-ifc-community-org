/**
 * VIEWAS-002 (Joseph, Dec 23, 2026: "View As menu is cut off for me"): opening the View as box in the profile menu
 * brings the whole list into view, and the menu itself always ends inside the window.
 */
import { expect, test } from '@playwright/test';

for (const [name, width, height] of [['a laptop window', 1280, 800], ['a short window', 1280, 640], ['a tall window', 1280, 1130], ['a phone', 390, 760]] as const) {
  test(`View as: every choice is on screen after opening the list, on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
      localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { view_as: true } }));
    });
    await page.goto('/members');
    await page.getByRole('button', { name: /Account menu/ }).click();
    const menu = page.getByRole('menu');
    await menu.getByRole('menuitem', { name: 'Choose a view' }).click();
    const rows = menu.getByRole('group', { name: 'View as' }).getByRole('menuitemradio');
    await expect(rows).toHaveCount(9);
    await expect(async () => {
      const box = (await menu.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      for (const row of [rows.first(), rows.last()]) {
        const r = (await row.boundingBox())!;
        expect(r.y).toBeGreaterThanOrEqual(box.y);
        expect(r.y + r.height).toBeLessThanOrEqual(box.y + box.height);
      }
    }).toPass({ timeout: 3000 });
  });
}
