/** email_insights (EMAILSEND-003) in a real browser: the tracking strip, its details and View sent copy, on the preview's cards. */
import { expect, test, type Page } from '@playwright/test';

const MODULES = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true, email_send_controls: true, email_insights: true };
async function open(page: Page, path: string) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, MODULES);
  await page.goto(path);
}

test('tracking on the tile and in the details, then the sent copy in its own tab with every link off', async ({ page, context }) => {
  await open(page, '/admin?tab=members&card=ob-0');
  const card = page.getByRole('article', { name: 'Alex Rivera' });
  const tile = card.getByRole('button', { name: 'Email 2, Welcome home: Link clicked (recorded). delivered, opened, clicked' });
  await expect(tile).toBeVisible();
  await tile.click();
  const box = card.getByTestId('email-insights');
  await expect(box).toContainText('Apple Mail can count an email as opened');
  const [tab] = await Promise.all([context.waitForEvent('page'), box.getByRole('link', { name: /View the sent copy of Welcome home/ }).click()]);
  await expect(tab.getByRole('heading', { level: 1, name: '2 · Welcome home' })).toBeVisible();
  await expect(tab.frameLocator('iframe').getByText('Hi Alex,')).toBeVisible();
  const hrefs = await tab.frameLocator('iframe').locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs.every((h) => h === '#')).toBe(true);
});
