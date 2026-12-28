/** The wording editor (EMAILSEND-002) in a real browser, on the preview's made-up cards. */
import { expect, test, type Page } from '@playwright/test';

const MODULES = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true, email_send_controls: true };
async function open(page: Page, path: string) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, MODULES);
  await page.goto(path);
}

test('edit the wording: save a draft, check Before and After, approve and use, and the preview shows the new words', async ({ page }) => {
  await open(page, '/admin/email-preview?signup=ob-1&email=1');
  await expect(page.frameLocator('iframe').getByText('Hi Nia,')).toBeVisible();
  await page.getByRole('button', { name: 'Edit wording' }).click();
  const editor = page.getByRole('region', { name: 'Edit the wording' });
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  // A link in the words is refused before saving.
  await editor.getByLabel('Message').fill('Come make films with us. https://example.test');
  await expect(editor.getByText('Links can’t go in the words. The button already carries the join link.')).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  await editor.getByLabel('Message').fill('Come make films with us. The link lasts {{link_days}} days.');
  await editor.getByLabel('Subject line').fill('Your spot is waiting, {{first_name}}');
  await editor.getByRole('button', { name: 'Save draft' }).click();

  const review = page.getByRole('region', { name: 'Check version 1 before it’s used' });
  await expect(review).toBeVisible();
  await expect(review.getByTestId('review-before')).toContainText('You’re invited to the Indie Film Collective');
  await expect(review.getByTestId('review-after')).toContainText('Your spot is waiting, Nia');
  await expect(review.getByTestId('review-after').frameLocator('iframe').getByText('Come make films with us. The link lasts 30 days.')).toBeVisible();
  await review.getByRole('button', { name: 'Approve and use' }).click();

  await expect(page.getByText('Version 1 is approved. Every invite email sent from now on uses it.')).toBeVisible();
  await expect(page.getByTestId('wording-history')).toContainText('Version 1 · In use');
  await expect(page.frameLocator('iframe[title="Preview of Welcome home"]').getByText('Come make films with us. The link lasts 30 days.')).toBeVisible();
});
