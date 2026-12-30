/** ROLES-002: the five new role categories behind role_categories_v2 (starts off), in a real browser, at computer and phone widths, on preview data. */
import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, modules: Record<string, boolean>, path = '/me/edit') {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}
const browse = (page: Page) => page.getByRole('group', { name: 'Browse by category' });
const BEFORE = ['Actor', 'Artist', 'Filmmaker'];
const NEW = ['Film Lover', 'Sponsor', 'Supporter', 'Industry', 'Learning'];
/** The directory's Role / Department list: its groups, by label (in the page on phones too, behind Filters). */
async function directoryGroups(page: Page) {
  await page.goto('/members');
  const select = page.getByLabel('Role / Department');
  await expect(select.locator('optgroup').first()).toBeAttached();
  return select.locator('optgroup').evaluateAll((gs) => gs.map((g) => (g as HTMLOptGroupElement).label));
}

test('switch off: the role picker and the directory show the categories from before, nothing new', async ({ page }) => {
  await signIn(page, {});
  await expect(browse(page).getByRole('button', { name: 'Filmmaker' })).toBeVisible();
  await expect(browse(page).getByRole('button')).toHaveText(BEFORE);
  await page.getByPlaceholder('Search all roles').fill('Film Fan');
  await expect(page.getByRole('group', { name: 'Roles' }).getByRole('button', { name: /^Film Fan/ })).toHaveCount(0);
  expect(await directoryGroups(page)).toEqual(['Departments', ...BEFORE.map((c) => `${c} roles`)]);
});

test('switch on: the five categories show, Industry lists Casting Director, a new role is picked; nothing is wider than the screen', async ({ page }) => {
  await signIn(page, { role_categories_v2: true });
  await expect(browse(page).getByRole('button')).toHaveText([...BEFORE, ...NEW]);
  await browse(page).getByRole('button', { name: 'Industry' }).click();
  const list = page.getByRole('group', { name: 'Roles' });
  for (const name of ['Agent or Manager', 'Casting Director', 'Distributor', 'Festival Programmer', 'Publicist', 'Sales Agent']) {
    await expect(list.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  await browse(page).getByRole('button', { name: 'Film Lover' }).click();
  await expect(list.getByRole('button', { name: /^Festival-goer/ })).toBeVisible();
  await list.getByRole('button', { name: /^Film Fan/ }).click();
  await expect(list.getByRole('button', { name: /^Film Fan/ })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  expect(await directoryGroups(page)).toEqual(['Departments', ...[...BEFORE, ...NEW].map((c) => `${c} roles`)]);
  await expect(page.getByLabel('Role / Department').locator('option[value="role:film-fan"]')).toHaveText('Film Fan');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
