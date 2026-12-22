/**
 * Call notifications (MSG-008, switch messenger_call_push, off) in a real browser: the web app manifest iPhone needs is valid
 * and its pictures load, nothing is cached by a service worker, and Settings has the Calls choice and, on an iPhone, the
 * Home Screen words. No notification is sent or asked for. With SHOTS8=<dir>/msg8 it saves screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const open = async (page: Page, call: boolean) => {
  await page.addInitScript((on) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { push_notifications: true, messenger_chat_heads: true, messenger_call_push: on } }));
    if (!localStorage.getItem('ifc-demo-outreach-v1')) localStorage.setItem('ifc-demo-outreach-v1', JSON.stringify({ keys: { brevo: false, onesignal: true }, push: { 'm-maya': true } }));
  }, call);
  await page.goto('/settings');
};

test('the web app manifest: valid, its pictures load, and no service worker is added', async ({ page }) => {
  await page.goto('/');
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.webmanifest');
  const r = await page.request.get('/manifest.webmanifest');
  const m = await r.json() as { name: string; display: string; start_url: string; icons: { src: string; sizes: string }[] };
  expect(m).toMatchObject({ name: 'Indie Film Collective', display: 'standalone', start_url: '/' });
  for (const icon of m.icons) {
    const size = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; }, icon.src);
    expect(size).toBe(icon.sizes);
  }
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test('Settings: the Calls choice only with its switch on, and kept', async ({ page }) => {
  await open(page, true);
  const calls = page.getByRole('switch', { name: 'Calls' });
  await calls.scrollIntoViewIfNeeded();
  await expect(calls).toBeChecked();
  if (process.env.SHOTS8) await page.screenshot({ path: `${process.env.SHOTS8}-settings-${test.info().project.name}.png` });
  await calls.click();
  await expect(calls).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Calls' })).not.toBeChecked();
});

test('switch off: no Calls choice', async ({ page }) => {
  await open(page, false);
  await expect(page.getByRole('switch', { name: 'Phone and browser notifications' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Calls' })).toHaveCount(0);
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE });
  test('it says to add the app to the Home Screen first', async ({ page }) => {
    await open(page, true);
    const words = page.getByText(/tap Share, then Add to Home Screen/);
    await words.scrollIntoViewIfNeeded();
    await expect(words).toBeVisible();
    if (process.env.SHOTS8) await page.screenshot({ path: `${process.env.SHOTS8}-iphone-${test.info().project.name}.png` });
  });
});
