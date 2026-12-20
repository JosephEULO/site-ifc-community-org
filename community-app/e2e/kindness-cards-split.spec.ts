/**
 * The Kindness Code in four cards (KC-004, switch kindness_cards_split, off) in a real browser, at computer and phone
 * widths, on preview data: off, the single card as today; on, four cards that each fit the screen without scrolling,
 * Back and Next, focus on each heading, one tick box at the end, and the same version agreed to (Version 1, or Version 2).
 */
import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, modules: Record<string, boolean>, path = '/connections') {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'The Collective Kindness Code' });

test('switch off: the single card, everything at once (no steps)', async ({ page }) => {
  await signIn(page, { code_of_conduct: true });
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('heading', { level: 3, name: 'The Collective Kindness Code' })).toBeVisible();
  await expect(dialog.getByRole('list', { name: 'We do', exact: true }).getByRole('listitem')).toHaveCount(6);
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Next' })).toHaveCount(0);
  await expect(dialog.getByText(/^Step \d of 4$/)).toHaveCount(0);
});

for (const v2 of [false, true]) {
  test(`switch on${v2 ? ' with Version 2' : ''}: four cards that fit the screen, Back and Next, one tick box, the same version`, async ({ page }) => {
    await signIn(page, { code_of_conduct: true, kindness_cards_split: true, ...(v2 ? { kindness_code_v2: true } : {}) });
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    const headings = ['Welcome to the community. Before you begin.', 'What we stand for', 'We do', 'Every member agrees to this Code'];
    for (let i = 0; i < 4; i++) {
      await expect(dialog.getByText(`Step ${i + 1} of 4`)).toBeVisible();
      await expect(dialog.getByRole('heading', { name: headings[i], exact: true })).toBeFocused();
      await expect(dialog.getByRole('link', { name: /Read the full Code/ })).toBeVisible();
      await expect(dialog.getByRole('checkbox')).toHaveCount(i === 3 ? 1 : 0);
      // One phone screen (390x844) or computer screen, no scrolling inside the pop-up, nothing wider than the screen.
      await page.waitForTimeout(300);
      const fit = await dialog.evaluate((d) => ({ extra: d.scrollHeight - d.clientHeight, h: d.getBoundingClientRect().height, screen: innerHeight, wide: document.documentElement.scrollWidth - innerWidth }));
      expect(fit.extra).toBeLessThanOrEqual(0);
      expect(fit.h).toBeLessThanOrEqual(fit.screen);
      expect(fit.wide).toBeLessThanOrEqual(0);
      if (i === 2) {
        const doBox = (await dialog.getByRole('heading', { name: 'We do', exact: true }).boundingBox())!;
        const dontBox = (await dialog.getByRole('heading', { name: 'We don’t' }).boundingBox())!;
        if (isPhone(page)) expect(dontBox.y).toBeGreaterThan(doBox.y + 40);
        else expect(Math.abs(dontBox.y - doBox.y)).toBeLessThan(2);
      }
      if (i === 1) {
        await dialog.getByRole('button', { name: 'Back' }).click();
        await expect(dialog.getByText('Step 1 of 4')).toBeVisible();
        await dialog.getByRole('button', { name: 'Next' }).click();
      }
      if (i < 3) await dialog.getByRole('button', { name: 'Next' }).click();
    }
    await expect(dialog.getByRole('button', { name: 'Next' })).toHaveCount(0);
    await expect(dialog.getByText(`The Kindness Code, version ${v2 ? 2 : 1}. If it changes, you’ll be asked to agree to the new version.`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Agree' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Tick the box to agree to the Kindness Code.');
    await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
    await dialog.getByRole('button', { name: 'Agree' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
  });
}

// Owner decision (KC-004): only ONE set of progress dots, the cards' own "Step X of 4". The welcome wizard's own progress
// (its setup bar and step list) is never shown above or behind the four cards; "Step X of 4" stays a polite live region.
for (const path of ['/welcome', '/']) {
  test(`switch on: on ${path} only the cards' own dots show, not the welcome wizard's progress`, async ({ page }) => {
    await signIn(page, { code_of_conduct: true, kindness_cards_split: true, onboarding: true }, path);
    const dialog = dialogOf(page);
    await expect(dialog.getByText('Step 1 of 4')).toBeVisible();
    await expect(dialog.getByText('Step 1 of 4')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('.kc-steps ol[aria-hidden="true"]')).toHaveCount(1);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: /setup|steps/i })).toHaveCount(0);
  });
}
