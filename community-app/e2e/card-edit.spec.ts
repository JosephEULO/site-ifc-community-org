/** Edit sign-up cards (signup_card_edit) in a real browser, at computer and phone widths, on preview data. */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, modules: Record<string, boolean>) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto('/admin?tab=members');
  const section = page.getByRole('region', { name: /^Onboarding/ });
  // The compact list (admin_card_v2) has rows, today's cards have headings.
  await expect(modules.admin_card_v2 ? section.getByRole('group', { name: 'Filter requests' }) : section.getByRole('heading', { name: 'Nia Reyes' })).toBeVisible();
  return section;
}

test('switch off: no Edit button on any card', async ({ page }) => {
  const section = await open(page, { onboarding: true, front_door_v2: true });
  await expect(section.getByRole('button', { name: /^Edit .*card$/ })).toHaveCount(0);
});

test('edit a card: the form fits the screen, saves, keeps the status and shows Edited', async ({ page }) => {
  const section = await open(page, { onboarding: true, front_door_v2: true, signup_card_edit: true });
  await expect(section.getByRole('button', { name: 'Edit Sam Lee’s card' })).toHaveCount(0); // joined: not editable
  await section.getByRole('button', { name: 'Edit Nia Reyes’s card' }).click();
  const form = page.getByRole('form', { name: 'Edit Nia Reyes’s card' });
  await expect(form).toBeVisible();
  await expect(form.getByLabel('First name')).toHaveValue('Nia');
  // Nothing wider than the screen (390 px on a phone).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await form.getByRole('textbox', { name: 'City', exact: true }).fill('Hoboken');
  await form.getByLabel('Second role (optional)').selectOption('editor');
  await form.getByLabel('Short bio (optional)').fill('I light small stories.');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  const card = section.locator('li').filter({ has: page.getByRole('heading', { name: 'Nia Reyes' }) });
  await expect(card).toContainText('Hoboken');
  await expect(card).toContainText('Cinematographer · Editor');
  await expect(card).toContainText('I light small stories.');
  await expect(card).toContainText(/Edited /);
  await expect(card).toContainText('New');
});

test('a photo that isn’t a JPEG is refused in the form; a JPEG is accepted', async ({ page }) => {
  const section = await open(page, { onboarding: true, front_door_v2: true, signup_card_edit: true });
  await section.getByRole('button', { name: 'Edit Alex Rivera’s card' }).click();
  const form = page.getByRole('form', { name: 'Edit Alex Rivera’s card' });
  await expect(form.getByTestId('photo-state')).toHaveText('No photo yet.');
  const file = form.locator('input[type="file"]');
  await file.setInputFiles({ name: 'not-a-photo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]) });
  await expect(form.getByRole('alert')).toHaveText('Choose a JPEG photo.');
  const jpeg = Buffer.alloc(2048); jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  await file.setInputFiles({ name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(form.getByTestId('photo-state')).toHaveText('New photo chosen: portrait.jpg');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
});

test('with the invitation card redesign on, Edit card is in the ⋯ menu', async ({ page }) => {
  const section = await open(page, { onboarding: true, front_door_v2: true, admin_card_v2: true, signup_card_edit: true });
  await section.locator('[data-row="ob-1"]').click();
  const card = page.getByRole('article', { name: 'Nia Reyes' });
  await card.getByTestId('card-menu').first().click();
  await page.getByRole('menuitem', { name: 'Edit card' }).click();
  const form = page.getByRole('form', { name: 'Edit Nia Reyes’s card' });
  await expect(form).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
});
