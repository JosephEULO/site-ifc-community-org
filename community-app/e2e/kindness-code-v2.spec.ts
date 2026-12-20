/**
 * Kindness Code Version 2 (KC-002, switch kindness_code_v2, off) in a real browser, at computer and phone widths, on preview
 * data: off, everything stays at Version 1; on, a new member agrees to Version 2; and the re-accept itself: a member who
 * agreed to Version 1 sees the same card once more, with "We’ve updated the Kindness Code", after the Super Admin turns
 * Version 2 on, and never again once they agree. With SHOTS=<dir> it also saves screenshots (deviceScaleFactor 2) as
 * kc-v2-<name>-<width>.png.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;
async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${SHOTS}/kc-v2-${name}-${width}.png`, fullPage });
}
async function signIn(page: Page, accountId: 'member' | 'admin', modules: Record<string, boolean>, path = '/connections') {
  await page.addInitScript(([id, mods]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, [accountId, modules] as const);
  await page.goto(path);
}
/** Move inside the app without reloading it (the preview keeps agreements for this visit only). */
async function goInApp(page: Page, path: string) {
  await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);
}
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'The Collective Kindness Code' });
async function agree(page: Page) {
  const dialog = dialogOf(page);
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await dialog.getByRole('button', { name: 'Agree' }).click();
  await expect(dialog).toHaveCount(0);
}

test('switch off: the card and the full Code stay at Version 1', async ({ page }) => {
  await signIn(page, 'member', { code_of_conduct: true });
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeVisible();
  await expect(dialog.getByText('The Indie Film Collective Code of Conduct', { exact: true })).toBeVisible();
  await expect(dialog.getByText('The Kindness Code, version 1. If it changes, you’ll be asked to agree to the new version.')).toBeAttached();
  await dialog.getByRole('link', { name: /Read the full Code/ }).click();
  await expect(page).toHaveURL(/\/code-of-conduct$/);
  await expect(page.getByText(/Treat every member with respect/).first()).toBeVisible();
  await expect(page.getByText('Begin and end every interaction with kindness.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'The five levels' })).toHaveCount(0);
});

test('switch on: a member who never agreed agrees to Version 2 (no "updated" line); the full Code is Version 2', async ({ page }) => {
  await signIn(page, 'member', { code_of_conduct: true, kindness_code_v2: true });
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeVisible();
  await expect(dialog.getByText('The Kindness Code, version 2. If it changes, you’ll be asked to agree to the new version.')).toBeAttached();
  await dialog.getByRole('link', { name: /Read the full Code/ }).click();
  await expect(page).toHaveURL(/\/code-of-conduct$/);
  await expect(page.getByText('Begin and end every interaction with kindness.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The five levels' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Community Standards' })).toHaveAttribute('href', '/community-standards');
  await shot(page, 'full-code', true);
});

test('the re-accept: agreed to Version 1, Version 2 turned on, the card shows once more with "updated", then never again', async ({ page }) => {
  // The Super Admin agrees to Version 1 first (the same pop-up every member sees).
  await signIn(page, 'admin', { code_of_conduct: true });
  await expect(dialogOf(page).getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeVisible();
  await agree(page);

  // Then turns Version 2 on in Admin, Modules (Admin stays open without agreeing).
  await goInApp(page, '/admin?tab=modules');
  const v2 = page.getByRole('switch', { name: 'Kindness Code version 2' });
  await v2.scrollIntoViewIfNeeded();
  await expect(v2).not.toBeChecked();
  await v2.click();
  await expect(v2).toBeChecked();

  // Back on a community page: the same card, with the "updated" intro and Version 2.
  await goInApp(page, '/connections');
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 2, name: 'We’ve updated the Kindness Code.' })).toBeFocused();
  await expect(dialog.getByText(/^This is version 2\. It now explains the AI Moderator/)).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 3, name: 'The Collective Kindness Code' })).toBeVisible();
  await expect(dialog.getByRole('list', { name: 'We do', exact: true }).getByRole('listitem')).toHaveCount(6);
  await expect(dialog.getByText('The Kindness Code, version 2. If it changes, you’ll be asked to agree to the new version.')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  await shot(page, 'reaccept-card');
  await dialog.getByRole('button', { name: 'Agree' }).scrollIntoViewIfNeeded();
  await shot(page, 'reaccept-agree');

  await agree(page);
  await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
  // Once agreed, it doesn't come back on another page.
  await goInApp(page, '/members');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(dialogOf(page)).toHaveCount(0);
});
