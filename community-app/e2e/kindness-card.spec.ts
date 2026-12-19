/** The Kindness Code card (KC-001) as a pop-up at login, in a real browser, at computer and phone widths, on preview data. */
import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, modules: Record<string, boolean>, path = '/connections') {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;

test('switch off: no pop-up, the page opens', async ({ page }) => {
  await signIn(page, {});
  await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('switch on: the card pops up, stays on Escape, keeps focus inside, and goes away once agreed', async ({ page }) => {
  await signIn(page, { code_of_conduct: true });
  const dialog = page.getByRole('dialog', { name: 'The Collective Kindness Code' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(dialog.getByRole('heading', { level: 2, name: 'The Collective Kindness Code' })).toBeFocused();
  await expect(dialog.getByRole('list', { name: 'We do', exact: true }).getByRole('listitem')).toHaveCount(6);
  await expect(dialog.getByRole('list', { name: 'We don’t' }).getByRole('listitem')).toHaveCount(5);
  await expect(dialog.getByText('Version 2')).toBeVisible();

  // Columns side by side on a computer, stacked on a phone.
  const doBox = await dialog.getByRole('heading', { name: 'We do', exact: true }).boundingBox();
  const dontBox = await dialog.getByRole('heading', { name: 'We don’t' }).boundingBox();
  if (isPhone(page)) expect(dontBox!.y).toBeGreaterThan(doBox!.y + 40);
  else expect(Math.abs(dontBox!.y - doBox!.y)).toBeLessThan(4);
  // Nothing is wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);

  await dialog.getByRole('button', { name: 'Agree' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Tick the box');
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await dialog.getByRole('button', { name: 'Agree' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
  await expect(page).toHaveURL(/\/connections$/);
});

test('switch on: Read the full Code opens the full Code', async ({ page }) => {
  await signIn(page, { code_of_conduct: true });
  const dialog = page.getByRole('dialog', { name: 'The Collective Kindness Code' });
  await dialog.getByRole('link', { name: /Read the full Code/ }).click();
  await expect(page).toHaveURL(/\/code-of-conduct$/);
  await expect(page.getByText('Begin and end every interaction with kindness.').first()).toBeVisible();
});
