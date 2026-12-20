/** email_send_controls (EMAILSEND-001) in a real browser, at computer and phone widths, on the preview's made-up cards. */
import { expect, test, type Page } from '@playwright/test';

const MODULES = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true, email_send_controls: true };
async function open(page: Page, path = '/admin?tab=members') {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, MODULES);
  await page.goto(path);
}

test('send from the card: hover Send, confirm with the preview a click away, then the tile updates', async ({ page, context }) => {
  await open(page, '/admin?tab=members&card=ob-1');
  const card = page.getByRole('article', { name: 'Nia Reyes' });
  await expect(card).toBeVisible();
  const tile = card.getByRole('button', { name: /^Email 2, Welcome home: Not sent$/ });
  await tile.hover();
  const send = card.getByRole('button', { name: 'Send email 2, Welcome home, to Nia Reyes' });
  await expect(send).toBeVisible();
  await send.click();
  const dialog = page.getByRole('dialog', { name: 'Send “2 · Welcome home” to Nia Reyes?' });
  await expect(dialog).toBeVisible();
  // The preview opens in its own tab, with every link turned off.
  const [tab] = await Promise.all([context.waitForEvent('page'), dialog.getByRole('link', { name: /Preview the exact email/ }).click()]);
  await expect(tab.getByRole('heading', { level: 1, name: '2 · Welcome home' })).toBeVisible();
  await expect(tab.frameLocator('iframe').getByText('Hi Nia,')).toBeVisible();
  await tab.close();
  await dialog.getByRole('button', { name: 'Send it' }).click();
  await expect(card.getByRole('status').filter({ hasText: 'Email sent to Nia Reyes.' })).toBeVisible();
  await expect(card.getByRole('button', { name: /^Email 2, Welcome home: Sent .+, no tracking$/ })).toBeVisible();
});

test('batch send all: pick the email, review the exact count, send, done', async ({ page }) => {
  await open(page);
  const batch = page.getByRole('group', { name: 'Batch send' });
  await expect(batch).toBeVisible();
  await expect(batch.getByRole('combobox', { name: 'Email' })).toHaveValue('1');
  await batch.getByRole('button', { name: 'Batch send all' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Review' }).click();
  const review = page.getByRole('dialog', { name: 'Send “2 · Welcome home” to 2 people?' });
  await expect(review.getByTestId('batch-count')).toHaveText('2 of 6 get it.');
  await review.getByRole('button', { name: 'Send to 2' }).click();
  await expect(page.getByText('Done. Sent: 2. Not sent: 0.')).toBeVisible();
});
