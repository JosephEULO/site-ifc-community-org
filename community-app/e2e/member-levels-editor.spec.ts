/**
 * Member levels, foldable and editable (member_levels_editor, MOD-001), in a real browser on preview data: by touch at 390,
 * 820 and 1180 px, and with the keyboard. With SHOTS=<dir> it also saves pictures (deviceScaleFactor 2) as mod1-*.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;

async function open(page: Page, modules: Record<string, boolean>, more: object = {}) {
  await page.addInitScript(([mods, extra]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods, ...extra }));
  }, [modules, more] as const);
  await page.goto('/admin?tab=modules');
  await expect(card(page)).toBeVisible();
}
const card = (page: Page) => page.getByRole('region', { name: 'Member levels' });
const head = (page: Page) => card(page).getByRole('button', { name: /^Member levels/ });
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('switch off: the plain card, with no buttons', async ({ page }) => {
  await open(page, {});
  await expect(card(page).getByRole('button')).toHaveCount(0);
  await expect(card(page)).toContainText('$19.99/mo');
});

for (const width of [390, 820, 1180]) {
  test.describe(`${width} px, by touch`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: true });
    test('folds, edits a level, confirms the price, and remembers what is open', async ({ page }, info) => {
      test.skip(info.project.name !== 'computer', 'one project is enough: the width is set here');
      await open(page, { member_levels_editor: true });
      await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
      await noOverflow(page);
      await head(page).tap();
      await card(page).getByRole('button', { name: /^Collective\+ Talent Opens/ }).tap();
      await card(page).getByRole('button', { name: 'Edit Collective+ Talent', exact: true }).tap();
      const form = page.getByRole('form', { name: 'Editing Collective+ Talent' });
      await noOverflow(page);
      // Everything to tap is at least 44 px high.
      for (const target of [form.getByRole('button', { name: 'Save' }), form.getByRole('button', { name: 'Cancel' }), head(page)]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await form.getByLabel('Shown name').fill('Collective+ Performer');
      await form.getByLabel(/^Monthly price/).fill('24.50');
      await form.getByRole('button', { name: 'Save' }).tap();
      const ask = page.getByRole('dialog', { name: 'Change the price of Collective+ Talent?' });
      await expect(ask).toContainText('From $19.99 to $24.50 a month, for new sign ups only.');
      await noOverflow(page);
      await ask.getByRole('button', { name: 'Change the price' }).tap();
      await expect(card(page).getByRole('button', { name: /^Collective\+ Performer Opens \d+ modules \$24\.50\/mo/ })).toBeVisible();
      await page.reload();
      await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(card(page).getByRole('button', { name: 'Edit Collective+ Performer' })).toBeVisible();
    });
  });
}

test('keyboard only: open, tick a module off for one level, save, and focus comes back to Edit', async ({ page }) => {
  await open(page, { member_levels_editor: true });
  await head(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button', { name: /^Community Opens/ })).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button', { name: 'Edit Community' })).toBeFocused();
  await page.keyboard.press('Enter');
  const form = page.getByRole('form', { name: 'Editing Community' });
  await expect(form.getByLabel('Shown name')).toBeFocused();
  await form.getByRole('checkbox', { name: /^Job board/ }).focus();
  await page.keyboard.press('Space');
  await form.getByRole('button', { name: 'Save' }).focus();
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('button', { name: 'Edit Community' })).toBeFocused();
  // The same setting as "Who can use it": everyone but Community still opens it.
  const rule = await page.evaluate(() => JSON.parse(localStorage.getItem('ifc-demo-admin-v1')!).moduleAccess.jobs);
  expect(rule).toEqual({ kind: 'min', tier: 'storyteller', below: 'locked' });
});

test.describe('pictures (SHOTS only)', () => {
  test.use({ deviceScaleFactor: 2, colorScheme: 'light' });
  test('closed, open, editing, price, confirmation', async ({ page }, info) => {
    test.skip(!SHOTS, 'SHOTS not set');
    const at = info.project.name === 'phone' ? 'phone-390' : 'computer-1280';
    const shot = (name: string) => page.screenshot({ path: `${SHOTS}/mod1-${name}-${at}.png` });
    const top = async (l: ReturnType<typeof head>) => { await l.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'instant' })); await page.waitForTimeout(400); };
    await page.addInitScript(() => localStorage.setItem('ifc-demo-settings-v1', JSON.stringify({ state: { byMember: { 'm-joseph': { theme: 'light' } } }, version: 0 })));
    await open(page, { member_levels_editor: true, collective_plus: true }, { moduleAccess: { jobs: { kind: 'pick', tiers: ['community', 'storyteller', 'studio'], below: 'view' } } });
    await top(head(page)); await shot('1-closed');
    await head(page).click();
    await card(page).getByRole('button', { name: /^Collective\+ Emerging Opens/ }).click();
    await top(head(page)); await shot('2-open');
    await card(page).getByRole('button', { name: /^Collective\+ Emerging Opens/ }).click();
    const talent = card(page).getByRole('button', { name: /^Collective\+ Talent Opens/ });
    await talent.click();
    await card(page).getByRole('button', { name: 'Edit Collective+ Talent', exact: true }).click();
    const form = page.getByRole('form', { name: 'Editing Collective+ Talent' });
    await form.getByLabel(/^Monthly price/).fill('24.50');
    await top(talent); await shot('3-editing-price');
    await form.getByRole('checkbox', { name: /^Job board/ }).click();
    const agree = form.getByRole('checkbox', { name: /^Yes, change/ });
    await agree.click();
    await agree.scrollIntoViewIfNeeded();
    await form.getByRole('button', { name: 'Save' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400); await shot('4-editing-modules');
    await form.getByRole('button', { name: 'Save' }).click();
    const ask = page.getByRole('dialog', { name: /Change the price/ });
    await expect(ask).toBeVisible(); await page.waitForTimeout(400); await shot('5-price-confirm');
    await ask.getByRole('button', { name: 'Change the price' }).click();
    await expect(talent).toContainText('$24.50/mo');
    await top(talent); await shot('6-saved');
  });
});
