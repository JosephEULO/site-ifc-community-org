/** Newsletter subscribers list (newsletter_subscribers_view, NEWS-002) in a real browser, at computer and phone widths, on preview data (made-up example.test addresses). */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, modules: Record<string, boolean>) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto('/admin?tab=outreach');
  await expect(page.getByRole('heading', { name: 'People who signed up on the site' })).toBeVisible();
}

test('switch off: the Newsletter panel has no Subscribers section', async ({ page }) => {
  await open(page, {});
  await expect(page.getByRole('heading', { name: 'Subscribers', exact: true })).toHaveCount(0);
});

test('switch on: totals, labels and Remove fit the screen; Open card opens the sign-up card', async ({ page }) => {
  await open(page, { newsletter_subscribers_view: true, onboarding: true, front_door_v2: true });
  const section = page.getByRole('region', { name: 'Subscribers' });
  await expect(section.getByRole('list', { name: 'Subscriber totals' })).toContainText('Everyone');
  const alex = section.getByRole('row').filter({ hasText: 'alex.rivera@example.test' });
  await expect(alex).toContainText('Full sign-up');
  await expect(section.getByRole('row').filter({ hasText: 'robin.hale@example.test' })).toContainText('Newsletter only');
  // Nothing wider than the screen (390 px on a phone).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await section.getByRole('button', { name: 'Remove robin.hale@example.test' }).click();
  await expect(section.getByText('Remove robin.hale@example.test from the newsletter list for good?')).toBeVisible();
  await section.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(section.getByText('robin.hale@example.test')).toHaveCount(0);
  await alex.getByRole('link', { name: 'Open the sign-up card for alex.rivera@example.test' }).click();
  await expect(page).toHaveURL(/tab=members&card=ob-0/);
});
