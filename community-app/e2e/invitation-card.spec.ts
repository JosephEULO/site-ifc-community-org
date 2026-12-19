/** The Invitation Management Card (admin_card_v2) in a real browser, at computer and phone widths, on preview data. */
import { expect, test, type Page } from '@playwright/test';

const MODULES = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true };
async function open(page: Page, path = '/admin?tab=members', modules: Record<string, boolean> = MODULES) {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
  const section = page.getByRole('region', { name: /^Onboarding/ });
  await expect(section.getByRole('group', { name: 'Filter requests' })).toBeVisible();
  return section;
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;

test('switch off: today’s card, no compact list', async ({ page }) => {
  const section = await (async () => {
    await page.addInitScript(() => {
      localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
      localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { onboarding: true } }));
    });
    await page.goto('/admin?tab=members');
    return page.getByRole('region', { name: /^Onboarding/ });
  })();
  await expect(section.getByRole('heading', { name: 'Nia Reyes' })).toBeVisible();
  await expect(section.getByRole('group', { name: 'Filter requests' })).toHaveCount(0);
});

test('open a card, switch tabs, open an email by click and close it with Escape', async ({ page }) => {
  const section = await open(page);
  await section.locator('[data-row="ob-0"]').click();
  await expect(page).toHaveURL(/card=ob-0/);
  const card = page.getByRole('article', { name: 'Alex Rivera' });
  await expect(card).toBeVisible();
  if (!isPhone(page)) await expect(page.getByRole('complementary', { name: 'Card for Alex Rivera' })).toBeVisible();
  await expect(card.getByTestId('referral-line')).toContainText('Referred by Maya Chen');
  await expect(card.getByTestId('referral-line')).toContainText('via Instagram · campaign: fall-festival');
  const email1 = card.getByRole('button', { name: 'Email 1, Welcome home: Link clicked (recorded)' });
  await email1.hover();
  await expect(card.getByRole('region', { name: '1 · Welcome home' })).toHaveCount(0);
  await email1.click();
  await expect(card.getByRole('region', { name: '1 · Welcome home' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('region', { name: '1 · Welcome home' })).toHaveCount(0);
  await expect(email1).toBeFocused();
  await card.getByRole('tab', { name: 'Profile' }).click();
  await expect(card.getByRole('tabpanel')).toContainText('alex.rivera@example.test');
  await card.getByRole('tab', { name: 'Profile' }).press('ArrowRight');
  await expect(card.getByRole('tab', { name: 'Email activity' })).toBeFocused();
  await card.getByRole('tab', { name: 'Email activity' }).press('ArrowRight');
  await expect(card.getByRole('tabpanel')).toContainText('Only the latest acceptance is kept');
});

test('the ⋯ menu works by keyboard, and Remove asks first', async ({ page }) => {
  const section = await open(page);
  const more = section.getByRole('button', { name: 'More actions for Alex Rivera' });
  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Resend invite email' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('menuitem', { name: 'Remove request…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Remove Alex Rivera’s sign-up for good');
  await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(section.locator('[data-row="ob-0"]')).toBeVisible();
});

test('a ?card= link opens that card straight away', async ({ page }) => {
  await open(page, '/admin?tab=members&card=ob-5');
  const card = page.getByRole('article', { name: 'Jordan Mbeki' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: /^Email 1, Welcome home: Sent .+, no tracking$/ })).toBeVisible();
});

test('Bulk invite asks with the count', async ({ page }) => {
  const section = await open(page);
  await section.getByRole('checkbox', { name: 'Pick Nia Reyes for Bulk invite' }).check();
  await section.getByRole('checkbox', { name: /^Pick Tomás/ }).check();
  await section.getByRole('button', { name: 'Bulk invite' }).click();
  await expect(page.getByRole('dialog', { name: 'Invite 2 people?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a ?card= link to an archived card still opens (above the list on a phone, in the panel on a computer)', async ({ page }) => {
  const section = await open(page, '/admin?tab=members&card=ob-6');
  const card = page.getByRole('article', { name: 'Riley Ortiz' });
  await expect(card).toBeVisible();
  if (isPhone(page)) await expect(section.getByTestId('card-outside')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Invite Riley Ortiz' })).toBeDisabled();
});

test('the open card fits the width: tabs on one row, nothing wider than the window', async ({ page }) => {
  await open(page, '/admin?tab=members&card=ob-0');
  const card = page.getByRole('article', { name: 'Alex Rivera' });
  const tabs = card.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  const tops = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size, 'the three tabs share one row').toBe(1);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
});
