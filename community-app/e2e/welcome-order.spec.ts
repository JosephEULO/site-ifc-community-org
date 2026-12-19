/**
 * WELCOME-001 (Dec 19, 2026) in a real browser, at computer and phone widths, on preview data (nothing is sent):
 * a new member joins, agrees to the Kindness Code, finishes the required profile, and only then gets the guided tour.
 * The tour never sits on the join page, a gate or the profile setup, and the place banner, "Live now" and the language
 * card stay out of the way until the gates are done. Admin pages open past the member gates for an admin.
 */
import { expect, test, type Page } from '@playwright/test';

const ALL = { guided_tour: true, code_of_conduct: true, profile_required: true, member_location: true, languages: true };
async function start(page: Page, accountId: string, modules: Record<string, boolean>) {
  await page.addInitScript(({ id, mods }) => {
    if (sessionStorage.getItem('e2e-init')) return; // set once, so a reload keeps what the test did
    sessionStorage.setItem('e2e-init', '1');
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, { id: accountId, mods: modules });
}
const tour = (page: Page) => page.getByRole('dialog', { name: 'Welcome to the Collective' });
async function quiet(page: Page) {
  await expect(tour(page)).toHaveCount(0);
  await expect(page.getByText('Where are you based?')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Live now' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Choose your language' })).toHaveCount(0);
}

test('join, then the Kindness Code, then the profile, then the tour', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, 'visitor', ALL);
  await page.goto('/join');
  await page.getByLabel('First name').fill('Dana');
  await page.getByLabel('Last name').fill('Whitfield');
  await page.getByLabel('Email').fill('dana.whitfield@example.test');
  await page.getByLabel('Password', { exact: true }).fill('filmmaker2026');
  await page.getByRole('button', { name: 'Create my account' }).click();

  // 1. The Kindness Code pop-up.
  const kc = page.getByRole('dialog', { name: 'The Collective Kindness Code' });
  await expect(kc).toBeVisible();
  await quiet(page);
  await kc.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await kc.getByRole('button', { name: 'Agree' }).click();
  await expect(kc).toHaveCount(0);

  // 2. The required profile, step by step, with nothing on top of it.
  await expect(page).toHaveURL(/\/welcome(\?step=photo)?$/);
  await expect(page.getByRole('heading', { name: 'Add a profile photo' })).toBeVisible();
  await quiet(page);
  await page.getByRole('button', { name: /Choose a photo/ }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles('public/demo/person-jasmine-allen.webp');
  await page.getByRole('dialog').getByRole('button', { name: 'Save picture' }).click();
  await expect(page).toHaveURL(/step=cover/);
  await quiet(page);
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL(/step=basics/);
  await quiet(page);
  await page.getByRole('combobox', { name: /Where you.re based/i }).fill('Asheville');
  await page.getByRole('option', { name: /^Asheville, North Carolina/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(/step=roles/);
  await quiet(page);
  await page.locator('main').getByRole('button', { name: /^Actor/ }).last().click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(/step=bio/);
  await quiet(page);
  await page.locator('main [contenteditable=true]').click();
  await page.keyboard.type('Documentary director in the Blue Ridge.');
  await page.getByRole('button', { name: 'Save and finish' }).click();

  // 3. Setup done: still no tour on the welcome page itself; it starts on the first community page.
  await expect(page.getByRole('heading', { name: /That's the setup|You're all set/ })).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to The Lounge' }).click();
  await expect(page).toHaveURL(/\/spaces\/lounge/);
  await expect(tour(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Live now' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(tour(page)).toHaveCount(0);
});

test('an admin who hasn’t agreed opens the admin pages; member pages still ask', async ({ page }) => {
  await start(page, 'admin', { code_of_conduct: true, profile_required: true, guided_tour: true });
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'The Collective Kindness Code' })).toHaveCount(0);
  await expect(tour(page)).toHaveCount(0);
  await page.goto('/members');
  await expect(page.getByRole('dialog', { name: 'The Collective Kindness Code' })).toBeVisible();
});

test('the language card closes and stays closed after a reload', async ({ page }) => {
  await start(page, 'member', { languages: true, guided_tour: true });
  await page.goto('/welcome');
  await page.getByRole('button', { name: 'Close the language card' }).click();
  await expect(page.getByRole('heading', { name: 'Choose your language' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose your language' })).toHaveCount(0);
});
