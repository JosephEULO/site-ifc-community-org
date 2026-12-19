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
  await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeFocused();
  await expect(dialog.getByRole('heading', { level: 3, name: 'The Collective Kindness Code' })).toBeVisible();
  const dos = dialog.getByRole('list', { name: 'We do', exact: true }).getByRole('listitem');
  const donts = dialog.getByRole('list', { name: 'We don’t' }).getByRole('listitem');
  await expect(dos).toHaveCount(6);
  await expect(donts).toHaveCount(6);
  await expect(dialog.getByText('The Kindness Code, version 1. If it changes, you’ll be asked to agree to the new version.')).toBeAttached();
  // The title is set in Fraunces at 650 (loaded as a variable font).
  const title = dialog.getByRole('heading', { level: 3, name: 'The Collective Kindness Code' });
  expect(await title.evaluate((h) => { const c = getComputedStyle(h); return [c.fontFamily.split(',')[0], c.fontWeight, c.fontSize]; })).toEqual(['Fraunces', '650', '37px']);
  expect(await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('650 37px Fraunces')))).toBe(true);

  // Columns side by side on a computer with row n of each lined up, stacked on a phone; the values grid too.
  const doBox = await dialog.getByRole('heading', { name: 'We do', exact: true }).boundingBox();
  const dontBox = await dialog.getByRole('heading', { name: 'We don’t' }).boundingBox();
  if (isPhone(page)) expect(dontBox!.y).toBeGreaterThan(doBox!.y + 40);
  else {
    expect(Math.abs(dontBox!.y - doBox!.y)).toBeLessThan(2);
    for (let i = 0; i < 6; i++) expect(Math.abs((await dos.nth(i).boundingBox())!.y - (await donts.nth(i).boundingBox())!.y)).toBeLessThan(2);
  }
  // Nothing is wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // The dialog scrolls inside itself (no taller than the screen); tabbing to Agree brings it into view.
  const fits = await dialog.evaluate((d) => ({ h: d.getBoundingClientRect().height, screen: innerHeight, scrolls: d.scrollHeight > d.clientHeight }));
  expect(fits.h).toBeLessThanOrEqual(fits.screen);
  expect(fits.scrolls).toBe(true);
  await dialog.getByRole('button', { name: 'Agree' }).focus();
  await expect(dialog.getByRole('button', { name: 'Agree' })).toBeInViewport();

  await dialog.getByRole('button', { name: 'Agree' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Tick the box to agree to the Kindness Code.');
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await expect(dialog.getByRole('alert')).toHaveText('');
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
  // The full Code is version 1: it opens on its own text, without the card-only lines (owner, Dec 19, 2026).
  await expect(page.getByText(/Treat every member with respect/).first()).toBeVisible();
  await expect(page.getByText('Begin and end every interaction with kindness.')).toHaveCount(0);
});
