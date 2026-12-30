/**
 * Member actions (member_actions) in a real browser, at computer and phone widths, on preview data: the ⋯ menu, each
 * confirm, Delete's typed confirmation and the member list after it, the suspension notice, and the public Community
 * Standards page. With SHOTS=<dir> it also saves screenshots (deviceScaleFactor 2) as member-actions-<name>-<width>.png.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${SHOTS}/member-actions-${name}-${width}.png` });
}
async function open(page: Page, path = '/admin?tab=members', modules: Record<string, boolean> = { member_actions: true }) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}

test('switch off: no ⋯ menu on member cards', async ({ page }) => {
  await open(page, '/admin?tab=members', {});
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Maya Okafor' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^More actions for/ })).toHaveCount(0);
});

test('the menu, the hibernate and suspend confirms', async ({ page }) => {
  await open(page);
  const menu = page.getByRole('button', { name: 'More actions for Maya Okafor' });
  await menu.scrollIntoViewIfNeeded();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Hibernate' })).toBeVisible();
  await shot(page, 'menu');
  await page.getByRole('menuitem', { name: 'Hibernate' }).click();
  const hib = page.getByRole('dialog', { name: 'Hibernate Maya Okafor?' });
  await expect(hib).toBeVisible();
  await shot(page, 'confirm-hibernate');
  await page.keyboard.press('Escape');
  await expect(hib).toHaveCount(0);
  await menu.click();
  await page.getByRole('menuitem', { name: 'Suspend…' }).click();
  const sus = page.getByRole('dialog', { name: 'Suspend Maya Okafor?' });
  await sus.getByRole('radio', { name: /Timed suspension/ }).check();
  await shot(page, 'confirm-suspend');
  await sus.getByRole('button', { name: 'Suspend' }).click();
  await expect(page.getByTestId('member-status').filter({ hasText: 'Suspended (level 3)' })).toBeVisible();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Lift suspension' }).click();
  await expect(page.getByRole('dialog', { name: 'Lift Maya Okafor’s suspension?' })).toBeVisible();
  await shot(page, 'confirm-lift');
});

test('Delete: two steps with the typed name; the card leaves the member view', async ({ page }) => {
  await open(page);
  const menu = page.getByRole('button', { name: 'More actions for Theo Marsh' });
  await menu.scrollIntoViewIfNeeded();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Delete member…' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete Theo Marsh?' })).toBeVisible();
  await shot(page, 'confirm-delete');
  await page.getByRole('button', { name: 'Continue' }).click();
  const second = page.getByRole('dialog', { name: 'Type to confirm' });
  await expect(second.getByRole('button', { name: 'Delete for good' })).toBeDisabled();
  await second.getByTestId('delete-confirm-input').fill('Theo Marsh');
  await shot(page, 'confirm-delete-typed');
  await second.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByRole('button', { name: 'More actions for Theo Marsh' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Theo Marsh' })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Members', exact: true }).scrollIntoViewIfNeeded();
  await shot(page, 'after-delete');
});

test('the suspension notice', async ({ page }) => {
  await page.goto('/account-suspended?reason=kindness_code&until=2027-01-05T17:00:00Z');
  const notice = page.getByTestId('suspension-notice');
  await expect(notice).toContainText('Your account is suspended');
  await expect(notice).toContainText('Reason: Kindness Code violation.');
  await shot(page, 'suspension-notice');
});

test('the staff guide and the public Community Standards page', async ({ page }) => {
  await open(page, '/admin?tab=moderation');
  await expect(page.getByRole('heading', { name: 'Moderation staff guide' })).toBeVisible();
  await shot(page, 'staff-guide');
  await page.goto('/community-standards');
  await expect(page.getByRole('heading', { name: 'Community Standards' })).toBeVisible();
  await expect(page.getByTestId('standards-levels').locator('li')).toHaveCount(5);
  await shot(page, 'community-standards');
});
