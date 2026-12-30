/** TOUR-002: "Take the tour" is always in the profile menu while the guided tour is on; Skip really ends it. */
import { expect, test } from '@playwright/test';

test('take the tour from the profile menu, skip it, and it is still there', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { guided_tour: true, mobile_layout_v2: true } }));
  });
  await page.goto('/members');
  const tour = page.getByRole('dialog', { name: 'Welcome to the Collective' });
  await tour.getByRole('button', { name: 'Skip the tour' }).click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('menuitem', { name: 'Take the tour' }).click();
    await expect(tour.getByRole('heading', { name: 'Welcome to the Collective' })).toBeFocused();
    await tour.getByRole('button', { name: 'Skip the tour' }).click();
    await page.waitForTimeout(600);
    await expect(tour).toHaveCount(0);
  }
});
