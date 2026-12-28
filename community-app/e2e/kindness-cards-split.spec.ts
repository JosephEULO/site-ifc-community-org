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
  await expect(dialog.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  await expect(dialog.getByText(/^Step \d of 4$/)).toHaveCount(0);
});

for (const v2 of [false, true]) {
  test(`switch on${v2 ? ' with Version 2' : ''}: the four photo cards (KC-008) fit the screen, Back and Continue, one tick box, Agree & Join`, async ({ page }) => {
    await signIn(page, { code_of_conduct: true, kindness_cards_split: true, ...(v2 ? { kindness_code_v2: true } : {}) });
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { level: 2, name: 'The Collective Kindness Code' })).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    const headings = ['The Collective Kindness Code', 'What we stand for', 'Dos and Don’ts', 'We look out for each other.'];
    for (let i = 0; i < 4; i++) {
      await expect(dialog.getByText(`Step ${i + 1} of 4`)).toBeAttached();
      await expect(dialog.getByText(`${i + 1} of 4`, { exact: true })).toBeVisible();
      await expect(dialog.getByText('· 1 min read', { exact: true })).toHaveCount(i < 3 ? 1 : 0);
      await expect(dialog.getByRole('heading', { name: headings[i], exact: true })).toBeFocused();
      await expect(dialog.getByRole('link', { name: 'Read the full code', exact: true })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Listen' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: /transcript/i })).toHaveCount(0);
      await expect(dialog.getByRole('checkbox')).toHaveCount(i === 3 ? 1 : 0);
      await expect(dialog.locator('[data-testid="kc-photo"]')).toHaveJSProperty('complete', true);
      // One phone screen (390x844) or computer screen, no scrolling inside the pop-up, nothing wider than the screen.
      await page.waitForTimeout(300);
      const fit = await dialog.evaluate((d) => ({ extra: d.scrollHeight - d.clientHeight, h: d.getBoundingClientRect().height, screen: innerHeight, wide: document.documentElement.scrollWidth - innerWidth }));
      expect(fit.extra).toBeLessThanOrEqual(0);
      expect(fit.h).toBeLessThanOrEqual(fit.screen);
      expect(fit.wide).toBeLessThanOrEqual(0);
      if (i === 2) {
        await expect(dialog.getByRole('list', { name: 'Do', exact: true }).getByRole('listitem')).toHaveCount(5);
        await expect(dialog.getByRole('list', { name: 'Don’t', exact: true }).getByRole('listitem')).toHaveCount(5);
        const doBox = (await dialog.getByRole('heading', { name: 'Do', exact: true }).boundingBox())!;
        const dontBox = (await dialog.getByRole('heading', { name: 'Don’t', exact: true }).boundingBox())!;
        if (isPhone(page)) expect(dontBox.y).toBeGreaterThan(doBox.y + 40);
        else expect(Math.abs(dontBox.y - doBox.y)).toBeLessThan(2);
      }
      if (i === 1) {
        await dialog.getByRole('button', { name: 'Back' }).click();
        await expect(dialog.getByText('Step 1 of 4')).toBeAttached();
        await dialog.getByRole('button', { name: 'Continue' }).click();
      }
      if (i < 3) await dialog.getByRole('button', { name: 'Continue' }).click();
    }
    await expect(dialog.getByRole('button', { name: 'Continue' })).toHaveCount(0);
    await expect(dialog.getByText(`Version ${v2 ? 2 : 1} · If the Code changes, we’ll ask you to agree to the new version.`)).toBeVisible();
    // No dashes in the cards' words.
    expect(await dialog.locator('section').textContent()).not.toMatch(/[—–]/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    const agree = dialog.getByRole('button', { name: 'Agree & Join' });
    await expect(agree).toBeDisabled();
    await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
    await expect(agree).toBeEnabled();
    await agree.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
  });
}

test('switch on: Tab wraps inside the pop-up (the language picker, the link, Listen, Continue)', async ({ page }) => {
  await signIn(page, { code_of_conduct: true, kindness_cards_split: true, languages: true });
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('heading', { level: 2, name: 'The Collective Kindness Code' })).toBeFocused();
  for (let k = 0; k < 6; k++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
});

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

// Listen (owner approval, Dec 20, 2026): the owner's recorded voice reading each card, from public/audio/kindness.
const LISTEN = /^(Listen|Pause)$/; // the button's name is only its visible word
const audioState = (page: Page) => page.locator('.kc-steps audio').evaluate((a: HTMLAudioElement) => ({ src: a.getAttribute('src'), paused: a.paused, time: a.currentTime }));

test('switch on: Listen plays each card’s own recording in a real browser; nothing loads first; Continue and Agree & Join stop it', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/audio/kindness/')) requested.push(new URL(r.url()).pathname); });
  await signIn(page, { code_of_conduct: true, kindness_cards_split: true });
  const dialog = dialogOf(page);
  await expect(dialog.getByText('Step 1 of 4')).toBeVisible();
  await expect(page.locator('.kc-steps audio')).toHaveAttribute('preload', 'none');
  await page.waitForTimeout(500);
  expect(requested).toEqual([]); // nothing fetched, nothing playing, before Listen
  for (let i = 1; i <= 4; i++) {
    const listen = dialog.getByRole('button', { name: LISTEN });
    await expect(listen).toHaveAttribute('aria-pressed', 'false');
    await expect(listen).toHaveText('Listen');
    await expect(listen).toHaveAccessibleName('Listen');
    await listen.click();
    await expect(listen).toHaveAttribute('aria-pressed', 'true');
    await expect(listen).toHaveText('Pause');
    await expect(listen).toHaveAccessibleName('Pause');
    await expect.poll(async () => (await audioState(page)).time).toBeGreaterThan(0); // really playing
    expect((await audioState(page)).src).toBe(`/audio/kindness/kindness-card-${i}-v2.mp3`);
    if (i < 4) {
      await dialog.getByRole('button', { name: 'Continue' }).click();
      expect((await audioState(page)).paused).toBe(true);
      await expect(dialog.getByRole('button', { name: LISTEN })).toHaveAttribute('aria-pressed', 'false');
    }
  }
  expect(requested).toEqual(expect.arrayContaining([1, 2, 3, 4].map((n) => `/audio/kindness/kindness-card-${n}-v2.mp3`)));
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await dialog.getByRole('button', { name: 'Agree & Join' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: /Connections/i })).toBeVisible();
});

test('switch on: a recording that can’t load hides its button and never blocks Agree', async ({ page }) => {
  await page.route('**/audio/kindness/*.mp3', (r) => r.fulfill({ status: 404, body: '' }));
  await signIn(page, { code_of_conduct: true, kindness_cards_split: true });
  const dialog = dialogOf(page);
  for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('button', { name: LISTEN }).click();
  await expect(dialog.getByRole('button', { name: LISTEN })).toHaveCount(0);
  await expect(dialog.getByRole('heading', { name: 'We look out for each other.' })).toBeFocused();
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await dialog.getByRole('button', { name: 'Agree & Join' }).click();
  await expect(dialog).toHaveCount(0);
});

test('switch on with Version 2, re-agreeing: no button on card 1 (its “updated” intro), Listen on cards 2 to 4', async ({ page }) => {
  // The Super Admin agrees to Version 1 on the four cards, turns Version 2 on, and is asked again.
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'admin', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, { code_of_conduct: true, kindness_cards_split: true });
  await page.goto('/connections');
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('button', { name: LISTEN })).toBeVisible(); // a first agreement: card 1 has it
  for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }).check();
  await dialog.getByRole('button', { name: 'Agree & Join' }).click();
  await expect(dialog).toHaveCount(0);
  const goInApp = (path: string) => page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);
  await goInApp('/admin?tab=modules');
  const v2 = page.getByRole('switch', { name: 'Kindness Code version 2' });
  await v2.scrollIntoViewIfNeeded();
  await v2.click();
  await expect(v2).toBeChecked();
  await goInApp('/connections');
  await expect(dialog.getByText('We’ve updated the Kindness Code.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: LISTEN })).toHaveCount(0);
  for (let i = 2; i <= 4; i++) {
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByRole('button', { name: LISTEN })).toBeVisible();
  }
  await expect(dialog.getByText('Version 2 · If the Code changes, we’ll ask you to agree to the new version.')).toBeVisible();
  // Re-agreeing keeps the plain Agree button (not Agree & Join).
  await expect(dialog.getByRole('button', { name: 'Agree', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Agree & Join' })).toHaveCount(0);
});
