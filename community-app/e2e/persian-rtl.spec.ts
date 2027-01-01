/**
 * Persian (LANG-016) in a real browser, on preview data: the site right to left at a phone's width, a foldable's (closed
 * and open) and a computer's. Checks: the page says it is Persian and right to left, its words are Persian, nothing scrolls
 * sideways that doesn't in English, the phone side menu opens from the left and stays inside the screen, the picker offers
 * Persian only once it is switched on, and picking English turns the page round again.
 * With SHOTS=<dir> it also saves screenshots as persian-<screen>-<width>.png.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const PERSIAN = /[\u067e\u0686\u0698\u06af\u06a9\u06cc]/; // پ چ ژ گ ک ی: letters Arabic doesn't have
/** The computer project keeps its mouse and the phone project its touch; a foldable is a phone that opens. */
const sizes = () => (test.info().project.name === 'phone'
  ? [{ width: 390, height: 844 }, { width: 344, height: 882 }, { width: 690, height: 829 }, { width: 884, height: 1104 }]
  : [{ width: 1280, height: 900 }, { width: 1512, height: 900 }]);

/** Persian switched on for the preview and picked, by a member in Settings or by a visitor in this browser. */
async function use(page: Page, lang: string, accountId = 'member', offered = true, modules: Record<string, boolean> = {}) {
  await page.addInitScript(([code, account, on, more]) => {
    if (localStorage.getItem('e2e-ready') === code) return;
    localStorage.setItem('e2e-ready', code);
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: account, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { languages: true, ...more } }));
    localStorage.setItem('ifc-demo-languages-v1', JSON.stringify({ enabled: [...new Set(['en', 'es', 'fr', 'pt', ...(on ? ['fa', code] : [])])], autoTranslate: false, byMember: { 'm-maya': { language: code, autoTranslate: false }, 'm-joseph': { language: code, autoTranslate: false } } }));
    localStorage.setItem('ifc-language', code);
  }, [lang, accountId, offered, modules] as const);
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const settled = async (page: Page) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500); };

const SCREENS: [name: string, path: string, account: string][] = [
  ['home', '/', 'member'], ['rooms', '/spaces', 'member'], ['events', '/events', 'member'], ['projects', '/projects', 'member'], ['members', '/members', 'member'],
  ['profile', '/members/maya-okafor', 'member'], ['casting', '/casting', 'member'], ['settings', '/settings', 'member'], ['sign-in', '/sign-in', 'visitor'], ['welcome', '/', 'visitor'],
];
for (const [name, path, account] of SCREENS) {
  test(`${name}: Persian, right to left, and no wider than the English page`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const own = page.viewportSize()!;
    const english = await context.browser()!.newContext({ ...(test.info().project.use), baseURL: test.info().project.use.baseURL });
    const other = await english.newPage();
    await use(other, 'en', account);
    await use(page, 'fa', account);
    await Promise.all([other.goto(path), page.goto(path)]);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#main, main').first()).toContainText(PERSIAN, { timeout: 15_000 });
    for (const size of sizes()) {
      await Promise.all([page.setViewportSize(size), other.setViewportSize(size)]);
      await Promise.all([settled(page), settled(other)]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-${name}-${size.width}.png` });
      const [mine, theirs] = [await sideways(page), await sideways(other)];
      expect.soft(mine, `${name} at ${size.width}: ${mine}px too wide, English ${theirs}px`).toBeLessThanOrEqual(Math.max(theirs, 0) + 1);
    }
    await page.setViewportSize(own);
    await english.close();
  });
}

test('the side menu opens from the left, stays inside the screen, and closes', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'the side menu is for phones and tablets');
  await use(page, 'fa');
  await page.goto('/');
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await settled(page);
    const tab = page.locator('[data-side-menu-tab]');
    const at = (await tab.boundingBox())!;
    expect(at.x).toBeLessThanOrEqual(1);
    await tab.click();
    const panel = page.locator('.ifc-side-menu');
    await expect(panel).toBeVisible();
    await page.waitForTimeout(400);
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.width).toBeLessThanOrEqual(Math.min(300, size.width * 0.82) + 1);
    await expect(panel).toContainText(PERSIAN);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-menu-${size.width}.png` });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
});

test('Persian is offered only once it is switched on', async ({ page }) => {
  await use(page, 'fa', 'visitor', false);
  await page.goto('/sign-in');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('option[value="fa"]')).toHaveCount(0);
});

test('picking English turns the page round again', async ({ page }) => {
  await use(page, 'fa', 'visitor');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.locator('select:has(option[value="fa"])').first().selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('the events calendar names the days without running them together, and English titles keep their order', async ({ page }) => {
  test.skip(test.info().project.name !== 'computer', 'the calendar stands beside the events on a computer');
  await use(page, 'fa');
  await page.goto('/events');
  const days = page.locator('table th[scope="col"]');
  await expect(days).toHaveCount(7);
  for (const day of await days.all()) expect(await day.evaluate((th) => th.scrollWidth - th.clientWidth)).toBeLessThanOrEqual(0);
  // "30-Day Short Film Challenge": the number stays in front of the words, on the page's side.
  const title = page.locator('.as-written', { hasText: /^30-Day/ }).first();
  await expect(title).toHaveCSS('unicode-bidi', 'plaintext');
  await expect(title).toHaveCSS('text-align', 'right');
});

test('a demo reel opens in a card over the Persian page, in Persian, and fits the screen', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route(/^https:\/\/(www\.youtube-nocookie\.com|i\.ytimg\.com)\//, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="background:#26313f"></body>' }));
  await use(page, 'fa', 'admin', true, { talent: true, reel_popup: true }); // members see the listings from a higher level
  await page.addInitScript(() => localStorage.setItem('ifc-demo-community-v1', JSON.stringify({ listings: { 'm-theo': {
    listed: true, headline: 'Actor, drama and dark comedy', availability: 'open', availableFrom: null, travel: 'regional', skills: ['Stage combat'],
    reelUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', playingAgeMin: 28, playingAgeMax: 38, unionStatus: null, experience: null, gear: [], dayRate: '', updatedAt: '2026-12-01T12:00:00.000Z',
  } } })));
  await page.goto('/talent');
  const reel = page.getByRole('button', { name: /^پخش شوریل: / });
  const card = page.getByRole('dialog', { name: /شوریل/ });
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await reel.click();
    const close = card.getByRole('button', { name: 'بستن شوریل' });
    await expect(close).toBeVisible();
    await expect(card.getByTitle('پلیر ویدیوی YouTube')).toBeVisible();
    await page.waitForTimeout(300); // the card's own fade
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-reel-${size.width}.png` });
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    // Right to left, the close button is at the left end of the card.
    const x = (await close.boundingBox())!;
    expect(x.x + x.width / 2).toBeLessThan(box.x + box.width / 2);
    await close.click();
    await expect(card).toHaveCount(0);
  }
});

test('the English Privacy Policy, with its AI guides part, reads left to right on the Persian page', async ({ page }) => {
  await use(page, 'fa', 'member', true, { legal_policies: true });
  await page.goto('/privacy-policy');
  const text = page.locator('article div[lang="en"]');
  const heading = text.getByRole('heading', { name: 'AI guides', exact: true });
  await expect(heading).toHaveCSS('direction', 'ltr');
  await expect(text.getByText('What the AI is sent:')).toHaveCSS('direction', 'ltr');
  await expect(page.locator('footer').getByText('فعلاً به انگلیسی هستند')).toHaveCount(1);
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await heading.scrollIntoViewIfNeeded();
    await settled(page);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-privacy-${size.width}.png` });
  }
});

test('the English Terms read left to right on the Persian page, and Settings says what is still in English', async ({ page }) => {
  await use(page, 'fa', 'member', true, { legal_policies: true });
  await page.goto('/terms-of-service');
  const text = page.locator('article div[lang="en"]');
  await expect(text).toHaveCSS('direction', 'ltr');
  await expect(text.locator('p').first()).toHaveCSS('direction', 'ltr');
  await expect(page.locator('article nav')).toHaveCSS('direction', 'rtl');
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await settled(page);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-terms-${size.width}.png` });
  }
  await page.goto('/settings');
  const note = page.locator('main').getByText('فعلاً به انگلیسی هستند').first();
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeVisible();
  if (SHOTS) for (const size of sizes()) { await page.setViewportSize(size); await note.scrollIntoViewIfNeeded(); await settled(page); await page.screenshot({ path: `${SHOTS}/persian-still-english-${size.width}.png` }); }
});

test('the blended member banner turns round: words on the right, picture shade with them, nothing off the side', async ({ page }) => {
  await use(page, 'fa', 'member', true, { profile_banner_v2: true, profile_banner_blend: true, badges: true, founding_member_badge: true, screening_film_details: true });
  await page.addInitScript(() => {
    const at = '2026-12-01T12:00:00.000Z';
    localStorage.setItem('ifc-demo-connections-v1', JSON.stringify({ sends: [], rows: ['m-maya', 'm-theo', 'm-rosa', 'm-sam', 'm-dev', 'm-joseph', 'm-june', 'm-luis'].map((f, i) => (
      { id: `conn-${i}`, requesterId: 'm-amara', addresseeId: f, status: 'accepted', createdAt: at, respondedAt: at })) }));
  });
  await page.goto('/members/amara-lin');
  const banner = page.locator('[data-blend]');
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await settled(page);
    await expect(banner.locator('[data-banner-connections]')).toContainText('ارتباط');
    await expect(banner.locator('[data-banner-awards] > button')).toContainText('دیدن همه');
    const frame = (await banner.boundingBox())!;
    const [name, crumb] = [(await banner.locator('h1').boundingBox())!, (await banner.locator('nav').first().boundingBox())!];
    const middle = frame.x + frame.width / 2;
    expect(name.x + name.width, `${size.width}: the name is on the right`).toBeGreaterThan(middle);
    expect(crumb.x, `${size.width}: the way back is on the right`).toBeGreaterThan(middle);
    if (await banner.getAttribute('data-blend') === 'wide') expect(await banner.locator('[data-banner-overlay]').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('270deg');
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-banner-${size.width}.png` });
  }
});

test('the video type menu is in Persian, and what a member picks shows under the video', async ({ page }) => {
  await use(page, 'fa', 'member', true, { video_types: true });
  await page.goto('/me/edit');
  const menu = page.locator('select:has(option[value="Edit reel"])').first();
  await expect(menu.locator('option[value="Edit reel"]')).toHaveText('شوریل تدوین');
  await menu.selectOption('Edit reel');
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await menu.scrollIntoViewIfNeeded();
    await settled(page);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-video-type-${size.width}.png` });
  }
  await page.getByRole('button', { name: 'ذخیرهٔ پروفایل' }).click();
  await page.waitForURL(/\/members\//);
  const kind = page.getByText('شوریل تدوین', { exact: true }).first();
  await expect(kind).toBeVisible();
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await kind.scrollIntoViewIfNeeded();
    await settled(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-featured-work-${size.width}.png` });
  }
});

const LAST_CARD = { fa: ['فعلاً به انگلیسی هستند', 'ادامه'], es: ['están en inglés', 'Continuar'], de: ['auf Englisch', 'Weiter'], ru: ['на английском', 'Продолжить'], fr: ['en anglais', 'Continuer'] } as const;
for (const [lang, [words, next]] of Object.entries(LAST_CARD)) {
  test(`the last Kindness Code card says what is still in English, and the buttons stay inside the cards (${lang})`, async ({ page }) => {
    await use(page, lang, 'member', true, { code_of_conduct: true, kindness_cards_split: true });
    await page.goto('/connections');
    const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('kc-photo') });
    const line = dialog.getByText(words);
    await page.evaluate(() => document.fonts.ready);
    const inside = async (button: Locator) => {
      const card = (await dialog.locator('.kc-screen').boundingBox())!;
      const b = (await button.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(card.x + 8);
      expect(b.x + b.width).toBeLessThanOrEqual(card.x + card.width - 8);
    };
    for (let i = 0; i < 3; i++) {
      await expect(line).toHaveCount(0);
      const go = dialog.getByRole('button', { name: next, exact: true });
      await inside(go);
      await go.click();
    }
    await expect(line).toBeVisible();
    await settled(page);
    // German and Russian words are longer: on a phone that card scrolls a little, with or without the line.
    if (lang === 'fa' || lang === 'es') expect(await dialog.evaluate((d) => d.scrollHeight - d.clientHeight)).toBeLessThanOrEqual(0);
    await inside(dialog.locator('button[type="submit"]'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/kindness-${lang}-${test.info().project.name}.png` });
  });
}

// Every language, at a closed Samsung Fold (344), a small Android phone (360) and a small iPhone (375): the gold button and Back stay inside the card.
for (const lang of ['en', 'es', 'fr', 'pt', 'it', 'de', 'zh', 'hi', 'ar', 'ja', 'ko', 'ru', 'vi', 'th', 'tl', 'fa']) {
  test(`the Kindness Code buttons stay inside the cards on narrow phones (${lang})`, async ({ page }) => {
    test.skip(test.info().project.name !== 'phone', 'Phone widths only.');
    const words = JSON.parse(readFileSync(resolve(import.meta.dirname, `../src/locales/${lang}/conduct.json`), 'utf8')).Steps as { back: string; continue: string };
    await use(page, lang, 'member', true, { code_of_conduct: true, kindness_cards_split: true });
    await page.goto('/connections');
    const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('kc-photo') });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    for (let i = 0; i < 4; i++) {
      const gold = i < 3 ? button(words.continue) : dialog.locator('button[type="submit"]');
      for (const size of [{ width: 344, height: 882 }, { width: 360, height: 800 }, { width: 375, height: 812 }]) {
        await page.setViewportSize(size);
        const card = (await dialog.locator('.kc-screen').boundingBox())!;
        for (const b of i > 0 ? [gold, button(words.back)] : [gold]) {
          const box = (await b.boundingBox())!;
          expect(box.x, `card ${i + 1} at ${size.width} px`).toBeGreaterThanOrEqual(card.x + 8);
          expect(box.x + box.width, `card ${i + 1} at ${size.width} px`).toBeLessThanOrEqual(card.x + card.width - 8);
        }
      }
      if (i < 3) await gold.click();
    }
  });
}

test('the Support Guide page is in Persian, and its safety line keeps 988', async ({ page }) => {
  await use(page, 'fa', 'admin', true, { support_guide: true });
  await page.goto('/support-guide');
  await expect(page.getByRole('heading', { name: 'Audrey، راهنمای پشتیبانی' }).first()).toBeVisible();
  // The English example in the question box keeps its own reading order.
  await expect(page.locator('main textarea').first()).toHaveAttribute('placeholder', /^\u2068How do I get my invite\?\u2069$/);
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await settled(page);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-guide-${size.width}.png` });
  }
});

test('the footer says what is still in English', async ({ page }) => {
  await use(page, 'fa');
  await page.goto('/');
  const line = page.locator('footer').getByText('فعلاً به انگلیسی هستند');
  for (const size of sizes()) {
    await page.setViewportSize(size);
    await line.scrollIntoViewIfNeeded();
    await settled(page);
    await expect(line).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/persian-footer-${size.width}.png` });
  }
});
