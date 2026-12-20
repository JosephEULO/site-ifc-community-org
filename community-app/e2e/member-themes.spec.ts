/**
 * Member themes (member_themes, THEMES-001) in a real browser, at computer and phone widths, on preview data: the
 * switch off leaves Settings as it was; on, the swatch cards apply a theme at once, keyboard included; the theme is on
 * the page before the app runs after a reload (no gold flash); light themes show the recoloured clapper logo.
 * With SHOTS=<dir> it also saves screenshots (deviceScaleFactor 2) as themes-app-<name>.png.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;

async function open(page: Page, path = '/settings', modules: Record<string, boolean> = { member_themes: true }) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}
const palette = (page: Page) => page.evaluate(() => document.documentElement.dataset.palette ?? null);
const cssVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const picker = (page: Page) => page.getByTestId('theme-picker');

test('switch off: Settings keeps dark, light and match my device, and no theme cards', async ({ page }) => {
  await open(page, '/settings', {});
  await expect(page.getByRole('radio', { name: /Match my device/ })).toBeAttached();
  await expect(picker(page)).toHaveCount(0);
  expect(await palette(page)).toBeNull();
});

test('choosing a theme applies at once, and a reload paints it before the app runs', async ({ page }) => {
  await open(page);
  await expect(picker(page).getByRole('radio', { name: /Golden Hour/ })).toBeChecked();
  await picker(page).getByTestId('theme-card-technicolor').click();
  await expect.poll(() => palette(page)).toBe('technicolor');
  expect(await cssVar(page, '--color-ink')).toBe('#1a0f1f');
  await expect(page.locator('img[src*="ifc-logo-hero-technicolor"]:visible, img[src*="ifc-logo-body-technicolor"]:visible').first()).toBeVisible();
  // Reload with the app's code blocked: only index.html's first-paint script can have put the theme on.
  await page.route('**/src/main.tsx*', (r) => r.abort());
  await page.reload();
  expect(await palette(page)).toBe('technicolor');
  expect(await cssVar(page, '--color-ink')).toBe('#1a0f1f');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
});

test('keyboard: arrow keys move through the cards and apply each theme', async ({ page }) => {
  await open(page);
  const golden = picker(page).getByRole('radio', { name: /Golden Hour/ });
  await golden.focus();
  await page.keyboard.press('ArrowDown');
  await expect(picker(page).getByRole('radio', { name: /Noir/ })).toBeChecked();
  await expect.poll(() => palette(page)).toBe('noir');
});

test('a light theme shows the clapper logo in its colours, not the light wordmark', async ({ page }) => {
  await open(page);
  await picker(page).getByTestId('theme-card-matinee').click();
  await expect.poll(() => palette(page)).toBe('matinee');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  await expect(page.locator('img[src*="ifc-logo-hero-matinee"]:visible, img[src*="ifc-logo-body-matinee"]:visible').first()).toBeVisible();
  await expect(page.locator('img[src*="light-plain"]')).toHaveCount(0);
});

test('the cards sit two to a row on a phone', async ({ page }) => {
  await open(page);
  const a = await picker(page).getByTestId('theme-card-golden_hour').boundingBox();
  const b = await picker(page).getByTestId('theme-card-noir').boundingBox();
  const c = await picker(page).getByTestId('theme-card-technicolor').boundingBox();
  expect(a && b && c).toBeTruthy();
  const width = page.viewportSize()!.width;
  if (width < 640) {
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2); // golden hour and noir share a row
    expect(c!.y).toBeGreaterThan(a!.y + 10); // technicolor starts the next one
  } else {
    expect(Math.abs(a!.y - c!.y)).toBeLessThan(2); // three to a row
  }
});

test('screenshots (SHOTS only)', async ({ page }, info) => {
  test.skip(!SHOTS, 'SHOTS not set');
  const computer = info.project.name === 'computer';
  if (computer) await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await picker(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/themes-app-picker-${computer ? '1440x900' : '390x844'}.png` });
  if (!computer) return;
  for (const id of ['noir', 'technicolor', 'matinee', 'location_scout']) {
    await picker(page).getByTestId(`theme-card-${id}`).click();
    await expect.poll(() => palette(page)).toBe(id);
    await page.goto('/');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/themes-app-home-${id}.png` });
    await page.goto('/settings');
  }
});
