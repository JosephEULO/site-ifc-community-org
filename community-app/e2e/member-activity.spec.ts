/**
 * A member's activity page (member_activity_page) in a real browser, at computer and phone widths, on preview data: the
 * Activity link on a member's card, the filter buttons, the filter kept in the address, a moderator's Moderation-only
 * view, and Not found while the switch is off. With SHOTS=<dir> it also saves screenshots (deviceScaleFactor 2) as
 * member-activity-<name>-<width>.png, at 1440×900 on a computer and 390×844 on a phone.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const phone = (page.viewportSize()?.width ?? 0) < 600;
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.screenshot({ path: `${SHOTS}/member-activity-${name}-${phone ? 390 : 1440}.png` });
}
async function open(page: Page, path: string, modules: Record<string, boolean> = { member_activity_page: true }, accountId = 'admin') {
  await page.addInitScript(({ mods, id }) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, { mods: modules, id: accountId });
  await page.goto(path);
}
const chips = (page: Page) => page.getByTestId('activity-filters').getByRole('button');
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test('switch off: no Activity link, and the page is Not found', async ({ page }) => {
  await open(page, '/admin?tab=members', {});
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Maya Okafor' }).first()).toBeVisible();
  await expect(page.getByTestId('member-activity-link')).toHaveCount(0);
  await page.goto('/admin/members/m-maya/activity');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('member-activity-page')).toHaveCount(0);
});

test('Super Admin: Activity link, filter buttons, filter in the address', async ({ page }) => {
  await open(page, '/admin?tab=members');
  const link = page.getByRole('link', { name: 'See Maya Okafor’s activity' });
  await link.scrollIntoViewIfNeeded();
  await shot(page, 'members-card');
  await link.click();
  await expect(page.getByRole('heading', { name: 'Maya Okafor’s activity' })).toBeVisible();
  await expect(page.getByTestId('activity-entry').first()).toBeVisible();
  await expect(chips(page).first()).toHaveText('All');
  await expect(page.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  await noSideScroll(page);
  await shot(page, 'all');

  await page.getByRole('button', { name: 'Moderation' }).click();
  await expect(page).toHaveURL(/\/admin\/members\/m-maya\/activity\?filter=moderation$/);
  await expect(page.getByRole('button', { name: 'Moderation' })).toHaveAttribute('aria-pressed', 'true');
  // Wait for the Moderation list itself (the list is named after its filter), not for text the All list also has.
  const list = page.getByRole('list', { name: 'Moderation' });
  await expect(list).toBeVisible();
  await expect(page.getByRole('list', { name: 'All' })).toHaveCount(0);
  await expect(list.getByText('Warning (level 2)')).toBeVisible();
  await expect(list.getByText('By AI Moderator')).toBeVisible();
  await expect(list.getByText('Reason: Kindness Code violation')).toBeVisible();
  // Every entry on the page is a Moderation entry: none of another category, and the list has entries (retrying checks).
  await expect(page.locator('[data-testid="activity-entry"]:not([data-category="moderation"])')).toHaveCount(0);
  await expect(list.getByTestId('activity-entry')).not.toHaveCount(0);
  await noSideScroll(page);
  await shot(page, 'moderation');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Moderation' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Staff actions' }).click();
  await expect(page.getByText('By Rae Okafor (staff)')).toBeVisible();
  await page.getByRole('button', { name: 'All' }).click();
  await expect(page).toHaveURL(/\/activity$/);
});

test('moderator: the Moderation filter only', async ({ page }) => {
  await open(page, '/admin/members/m-maya/activity?filter=moderation', { member_activity_page: true }, 'moderator');
  await expect(page.getByRole('heading', { name: 'Maya Okafor’s activity' })).toBeVisible();
  await expect(chips(page)).toHaveText(['Moderation']);
  await expect(page.getByText('As a moderator, you see this member’s moderation history only.')).toBeVisible();
  await expect(page.getByRole('link', { name: '← Back to Moderation' })).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'moderator');
});
