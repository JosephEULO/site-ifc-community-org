/** The Send Feedback card (FEEDBACK-001) in a real browser, at computer and phone widths, on preview data. */
import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, modules: Record<string, boolean>, path = '/help') {
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, modules);
  await page.goto(path);
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('switch off: Help is as before, with no card buttons', async ({ page }) => {
  await signIn(page, {});
  await expect(page.getByRole('heading', { level: 1, name: /Help/i })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask a question' })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('switch on: each type opens the card, which keeps focus, attaches a screenshot, sends and says thanks', async ({ page }) => {
  await signIn(page, { feedback_card: true });
  const dialog = page.getByRole('dialog', { name: 'Send Feedback' });
  for (const [button, type] of [['Report a bug', 'Bug'], ['Share an idea', 'Idea'], ['Ask a question', 'Question']] as const) {
    await page.getByRole('button', { name: button }).first().click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: type })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // Focus goes back to the button that opened it.
    await expect(page.getByRole('button', { name: button }).first()).toBeFocused();
  }

  await page.getByRole('button', { name: 'Report a bug' }).first().click();
  // The three type buttons are equal, and in a row even on a phone.
  const boxes = await Promise.all(['Bug', 'Idea', 'Question'].map((n) => dialog.getByRole('radio', { name: n }).boundingBox()));
  expect(Math.abs(boxes[0]!.width - boxes[2]!.width)).toBeLessThan(2);
  expect(Math.abs(boxes[0]!.y - boxes[2]!.y)).toBeLessThan(2);
  // Near full width on a phone, a centred card on a computer; never wider than the screen.
  const card = (await dialog.boundingBox())!;
  const vw = page.viewportSize()!.width;
  if (isPhone(page)) expect(card.width).toBeGreaterThan(vw - 24);
  else expect(card.width).toBeLessThan(600);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  for (let i = 0; i < 10; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);

  const send = dialog.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();
  await dialog.getByLabel('What happened, or what would help?').fill('The Save button on Settings does nothing.');
  await expect(dialog.getByText('41 / 2,000')).toBeVisible();
  await expect(send).toBeEnabled();
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByRole('img', { name: 'Your screenshot' })).toBeVisible();
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'clip.gif', mimeType: 'image/gif', buffer: PNG });
  await expect(dialog.getByRole('alert')).toHaveText('Attach a PNG, JPEG or WebP image.');
  await send.click();
  // The thank-you names the dialog now, then it closes by itself.
  const thanks = page.getByRole('dialog', { name: 'Thanks — it’s with the team' });
  await expect(thanks.getByRole('status')).toBeVisible();
  await expect(thanks).toHaveCount(0, { timeout: 6000 });
});

test('Report a Bug opens the card on Bug', async ({ page }) => {
  await signIn(page, { feedback_card: true, report_bug: true }, '/report-bug');
  const dialog = page.getByRole('dialog', { name: 'Send Feedback' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Bug' })).toHaveAttribute('aria-checked', 'true');
});

// Screenshots for review (deviceScaleFactor 2), only when asked: FEEDBACK_SHOTS=<folder>.
test('screenshots', async ({ browser }, info) => {
  const dir = process.env.FEEDBACK_SHOTS;
  test.skip(!dir, 'FEEDBACK_SHOTS not set');
  const phone = info.project.name === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark', isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage();
  await signIn(page, { feedback_card: true });
  const tag = phone ? '390' : '1440';
  const dialog = page.getByRole('dialog', { name: 'Send Feedback' });
  for (const [button, type] of [['Report a bug', 'bug'], ['Share an idea', 'idea'], ['Ask a question', 'question']] as const) {
    await page.getByRole('button', { name: button }).first().click();
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/feedback-card-${type}-${tag}.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Report a bug' }).first().click();
  await dialog.getByLabel('What happened, or what would help?').fill('The Save button on Settings does nothing when I change my handle.');
  const shot = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200;
    const g = c.getContext('2d')!; g.fillStyle = '#1d1d21'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fcc01a'; g.fillRect(24, 24, 120, 24); g.fillStyle = '#b0b0b4'; g.fillRect(24, 70, 260, 12); g.fillRect(24, 92, 200, 12);
    return c.toDataURL('image/png').split(',')[1];
  });
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'settings-page.png', mimeType: 'image/png', buffer: Buffer.from(shot, 'base64') });
  await expect(dialog.getByRole('img', { name: 'Your screenshot' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${dir}/feedback-card-attached-${tag}.png` });
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('dialog', { name: 'Thanks — it’s with the team' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${dir}/feedback-card-success-${tag}.png` });
  await ctx.close();
});
