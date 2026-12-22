/**
 * Messenger chat heads and one-to-one calls (MSG-001, switch messenger_chat_heads, off) in a real browser, at computer and
 * phone widths, on preview data (made-up people): off, the docked chat is as before; on, the window's four icons, minimise
 * into a round bubble that reopens the chat as left, close removing window and bubble, an outgoing call ("Calling…"), and
 * an incoming call that rings with Accept and Decline.
 */
import { expect, test, type Page } from '@playwright/test';

const MOCK_KEY = 'ifc-demo-messenger-v1';
async function signIn(page: Page, modules: Record<string, boolean>, ring?: 'voice' | 'video') {
  await page.addInitScript(([mods, key, kind]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (kind && !sessionStorage.getItem('rang')) {
      sessionStorage.setItem('rang', '1');
      localStorage.setItem(key as string, JSON.stringify({ calls: [{ id: 'call-e2e-1', callerId: 'm-theo', calleeId: 'm-maya', kind, status: 'ringing', createdAt: new Date().toISOString() }], lastActive: {} }));
    }
  }, [modules, MOCK_KEY, ring ?? null] as const);
  await page.goto('/connections');
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const ON = { messages: true, docked_desktop_chat: true, messenger_chat_heads: true };
const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{"calls":[]}') as { calls: { status: string }[] }, MOCK_KEY);

test('switch off: docked chat as before, no call icons, nothing rings', async ({ page }) => {
  test.skip(isPhone(page), 'docked chat is for computers when the chat heads switch is off');
  await signIn(page, { messages: true, docked_desktop_chat: true }, 'video');
  const rail = page.getByRole('navigation', { name: 'Recent chats' });
  await rail.getByRole('button', { name: /^Open chat with Theo/ }).click();
  const win = page.getByRole('region', { name: /^Chat with Theo/ });
  await expect(win).toBeVisible();
  await expect(win.getByRole('button', { name: /^Call Theo/ })).toHaveCount(0);
  await expect(win.getByRole('button', { name: /^Video call Theo/ })).toHaveCount(0);
  await page.waitForTimeout(5000);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('switch on: four icons, minimise to a round bubble that reopens as left, close removes window and bubble', async ({ page }) => {
  await signIn(page, ON);
  const rail = page.getByRole('navigation', { name: 'Recent chats' });
  await rail.getByRole('button', { name: /^Open chat with Theo/ }).click();
  const win = page.getByRole('region', { name: /^Chat with Theo/ });
  await expect(win).toBeVisible();
  for (const name of [/^Call Theo/, /^Video call Theo/, /^Minimise chat with Theo/, /^Close chat with Theo/]) await expect(win.getByRole('button', { name })).toBeVisible();
  await expect(win.getByText(/^Active (now|\d+[mhd] ago)$/)).toBeVisible();
  const box = (await win.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await win.getByLabel(/^Message Theo/).fill('Half a thought');
  await win.getByRole('button', { name: /^Minimise chat with Theo/ }).click();
  await expect(win).toBeHidden();
  const head = rail.getByRole('button', { name: /^Open chat with Theo/ });
  await expect(head).toBeVisible();
  // A round face: the photo's corner radius is at least half its size (Tailwind's rounded-full is a huge radius).
  const round = await head.evaluate((el) => { const pic = el.querySelector('span') ?? el; return parseFloat(getComputedStyle(pic).borderRadius) >= pic.getBoundingClientRect().height / 2; });
  expect(round).toBe(true);
  await head.click();
  await expect(win).toBeVisible();
  await expect(win.getByLabel(/^Message Theo/)).toHaveValue('Half a thought');
  await win.getByRole('button', { name: /^Close chat with Theo/ }).click();
  await expect(win).toHaveCount(0);
  await expect(rail.getByRole('button', { name: /^Open chat with Theo/ })).toHaveCount(0);
});

for (const kind of ['voice', 'video'] as const) {
  test(`switch on: an outgoing ${kind} call shows "Calling…" with camera, mic and a red hang-up`, async ({ page }) => {
    await signIn(page, ON);
    await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
    const win = page.getByRole('region', { name: /^Chat with Theo/ });
    await win.getByRole('button', { name: kind === 'voice' ? /^Call Theo/ : /^Video call Theo/ }).click();
    const call = page.getByRole('dialog', { name: /^Call with Theo/ });
    await expect(call.getByText('Calling…')).toBeVisible();
    await expect(call.getByText('Theo Marsh')).toBeVisible();
    for (const name of [/^Turn camera (on|off)$/, 'Mute', 'Hang up']) await expect(call.getByRole('button', { name })).toBeVisible();
    if (kind === 'video') await expect(call.getByText('Your camera')).toBeVisible();
    if (kind === 'video') {
      // A video call opens in the middle of the screen (owner, Dec 22, 2026).
      const b = (await call.boundingBox())!;
      const v = page.viewportSize()!;
      expect(Math.abs(b.x + b.width / 2 - v.width / 2)).toBeLessThanOrEqual(8);
      expect(Math.abs(b.y + b.height / 2 - v.height / 2)).toBeLessThanOrEqual(8);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-video-${isPhone(page) ? 'phone' : 'computer'}.png` });
    }
    await call.getByRole('button', { name: 'Hang up' }).click();
    await expect(call.getByText('Call cancelled.')).toBeVisible();
    expect((await stored(page)).calls[0]?.status).toBe('cancelled');
    await expect(call).toHaveCount(0, { timeout: 6000 });
  });
}

test('switch on: an incoming call rings with Accept and Decline; Accept connects and hang-up ends it', async ({ page }) => {
  await signIn(page, ON, 'video');
  const ring = page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await expect(ring.getByText('Incoming video call')).toBeVisible();
  await expect(ring.getByRole('button', { name: 'Decline' })).toBeVisible();
  await ring.getByRole('button', { name: 'Accept' }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect(call.getByText(/^0:\d\d$/)).toBeVisible();
  expect((await stored(page)).calls[0]?.status).toBe('accepted');
  await call.getByRole('button', { name: 'Hang up' }).click();
  await expect(call.getByText('Call ended.')).toBeVisible();
});

test('switch on: Decline stops the ringing', async ({ page }) => {
  await signIn(page, ON, 'voice');
  const ring = page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  await expect(ring.getByText('Incoming voice call')).toBeVisible({ timeout: 10_000 });
  await ring.getByRole('button', { name: 'Decline' }).click();
  await expect(ring).toHaveCount(0);
  expect((await stored(page)).calls[0]?.status).toBe('declined');
});

test('switch on: the tabbed window and the Messages page have the call buttons too (MSG-002)', async ({ page }) => {
  await signIn(page, { ...ON, delete_notifications_messages: true });
  if (!isPhone(page)) {
    await page.getByRole('button', { name: 'All chats', exact: false }).first().click();
    await page.getByRole('tab', { name: /^Messages/ }).click();
    await page.getByRole('list', { name: 'Your conversations' }).getByRole('button', { name: /Theo Marsh/ }).click();
    await expect(page.getByRole('button', { name: /^Call Theo/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete chat' })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-tabbed.png` });
  }
  await page.goto('/messages/conv-theo-maya');
  const video = page.getByRole('button', { name: /^Video call Theo/ });
  await expect(video).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-page-${isPhone(page) ? 'phone' : 'computer'}.png` });
  // The phone icon isn't covered by the name (a narrow header once hid it), and the last text action stays on screen.
  await page.getByRole('button', { name: /^Call Theo/ }).click({ trial: true });
  const del = (await page.getByRole('button', { name: 'Delete chat' }).boundingBox())!;
  expect(del.x + del.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const box = (await video.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await video.click();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toBeVisible();
});
