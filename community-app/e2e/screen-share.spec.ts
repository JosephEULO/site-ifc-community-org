/**
 * Sharing a screen (MSG-005, switch messenger_screen_share, off) in a real browser, at computer and phone widths, on preview
 * data (made-up people): off, no button; on, a computer has Share screen in video calls, a phone doesn't; someone else's
 * screen is shown whole and large with everyone small beside or below it, and full screen works; sharing your own shows a notice with
 * Stop; a meeting does the same. The pictures and the shared page are drawn by e2e/fakeCallVideo.ts, so this says nothing
 * about a real browser's screen chooser or real video between people. With SHOTS5=<dir>/msg5 it saves screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { fakeCallVideo } from './fakeCallVideo';

test.use({ deviceScaleFactor: 2 });
const ON = { messages: true, docked_desktop_chat: true, messenger_chat_heads: true, messenger_group_calls: true, messenger_screen_share: true, realtime_video: true, live: true };
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS5) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS5}-${name}-${test.info().project.name}.png` }); } };
const THEO = { id: 'm-theo', name: 'Theo Marsh', photo: 'person-ethan-brooks' };
const REST = [{ id: 'm-amara', name: 'Amara Blake', photo: 'person-nia-thompson', tall: true }, { id: 'm-luis', name: 'Luis Ortega', photo: 'person-mateo-alvarez' }, { id: 'm-june', name: 'June Park', photo: 'person-lena-cho' }];
const ME = { photo: 'person-jasmine-allen' };
type Win = Window & { fakeScreen: (id: string | null) => void };

async function ringing(page: Page, modules: Record<string, boolean>, kind: 'video' | 'voice' = 'video', group = false) {
  await page.addInitScript(([mods, k, others]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (sessionStorage.getItem('rang')) return;
    sessionStorage.setItem('rang', '1');
    const at = new Date().toISOString();
    const people = others.length ? [...others.map((id) => ({ id, state: 'in' })), { id: 'm-maya', state: 'ringing', by: 'm-theo', rungAt: at }] : undefined;
    localStorage.setItem('ifc-demo-messenger-v1', JSON.stringify({ calls: [{ id: 'call-e2e-s', callerId: 'm-theo', calleeId: people ? 'm-amara' : 'm-maya', kind: k, status: people ? 'accepted' : 'ringing', createdAt: at, answeredAt: people ? at : null, people }], lastActive: {} }));
  }, [modules, kind, group ? [THEO, ...REST].map((p) => p.id) : []] as const);
  await page.goto('/connections');
  await page.getByRole('alertdialog', { name: /is calling/ }).getByRole('button', { name: 'Accept' }).click({ timeout: 10_000 });
  const call = page.getByRole('dialog', { name: group ? 'Group call' : /^Call with Theo/ });
  await expect(call).toBeVisible();
  return call;
}

test('switch off, a voice call, or a phone: no Share screen button', async ({ page }) => {
  await fakeCallVideo(page, [THEO], ME);
  const call = await ringing(page, { ...ON, messenger_screen_share: false });
  await expect(call.getByRole('button', { name: 'Hang up' })).toBeVisible();
  await expect(call.getByRole('button', { name: 'Share screen' })).toHaveCount(0);
});
test('a voice call has no Share screen button', async ({ page }) => {
  await fakeCallVideo(page, [THEO], ME);
  const call = await ringing(page, ON, 'voice');
  await expect(call.getByRole('button', { name: 'Hang up' })).toBeVisible();
  await expect(call.getByRole('button', { name: 'Share screen' })).toHaveCount(0);
});

test('sharing mine: the button, the notice with Stop, and the call as before afterwards', async ({ page }) => {
  await fakeCallVideo(page, [THEO], ME);
  const call = await ringing(page, ON);
  await expect(call.getByLabel('Theo Marsh’s video')).toBeVisible();
  const share = call.getByRole('button', { name: 'Share screen' });
  if (isPhone(page)) { await expect(share).toHaveCount(0); return; }
  await shot(page, 'button');
  await share.click();
  await expect(call.getByText('You are sharing your screen')).toBeVisible();
  await expect(call.getByLabel('Theo Marsh’s video')).toBeVisible();
  await expect(call.getByText('Calls are never recorded.')).toBeVisible();
  await shot(page, 'mine');
  await call.getByRole('button', { name: 'Stop sharing' }).first().click();
  await expect(call.getByText('You are sharing your screen')).toHaveCount(0);
  await expect(share).toBeEnabled();
});

for (const group of [false, true]) {
  test(`watching theirs in a ${group ? 'group' : 'one-to-one'} call: whole and large, people small beside it, and back again`, async ({ page }) => {
    test.setTimeout(60_000);
    await fakeCallVideo(page, group ? [THEO, ...REST] : [THEO], ME, 'm-theo');
    const call = await ringing(page, ON, 'video', group);
    const screen = call.getByTestId('shared-screen');
    await expect(screen).toBeVisible();
    await expect(screen.getByRole('status')).toHaveText('Theo Marsh is sharing their screen');
    await expect(call.getByTestId('call-person')).toHaveCount(group ? 5 : 2);
    const own = page.viewportSize()!;
    for (const s of isPhone(page) ? [{ ...own, name: '' }, { width: 844, height: 390, name: '-sideways' }] : [{ ...own, name: '' }, { width: 1024, height: 640, name: '-1024' }, { width: 375, height: 700, name: '-narrow' }]) {
      await page.setViewportSize({ width: s.width, height: s.height });
      await page.waitForTimeout(400);
      const video = screen.locator('video');
      expect(await video.evaluate((el) => getComputedStyle(el).objectFit)).toBe('contain');
      const win = (await call.boundingBox())!; const at = (await screen.boundingBox())!; const row = (await call.getByRole('list', { name: 'People in the call' }).locator('..').boundingBox())!;
      const hang = (await call.getByRole('button', { name: 'Hang up' }).boundingBox())!; const logo = (await call.getByTestId('call-logo').boundingBox())!;
      const picture = (await video.boundingBox())!;
      // The window fits, one thing below the other, and the shared screen is the largest of them.
      expect(win.y + win.height).toBeLessThanOrEqual(s.height);
      if (win.width > 704) expect(at.x + at.width).toBeLessThanOrEqual(row.x + 1); else expect(at.y + at.height).toBeLessThanOrEqual(row.y + 1);
      expect(row.y + row.height).toBeLessThanOrEqual(hang.y + 1);
      expect(picture.height, s.name).toBeGreaterThan(s.height < 500 ? 60 : win.width > 704 ? 320 : 170); expect(at.width).toBeGreaterThan(win.width * 0.8);
      expect(hang.x + hang.width).toBeLessThanOrEqual(win.x + win.width);
      expect(hang.x + hang.width <= logo.x || logo.y + logo.height <= hang.y, `logo on Hang up${s.name}`).toBe(true);
      const covers = logo.x < at.x + at.width && at.x < logo.x + logo.width && logo.y < at.y + at.height - 1 && at.y < logo.y + logo.height - 1;
      expect(covers, `logo over the screen${s.name}`).toBe(false);
      await shot(page, `theirs-${group ? 'group' : 'two'}${s.name}`);
    }
    await page.setViewportSize(own);
    if (!isPhone(page)) await expect(call.getByRole('button', { name: 'Share screen' })).toBeDisabled();
    await screen.getByRole('button', { name: 'Full screen' }).click();
    await expect(screen.getByRole('button', { name: 'Leave full screen' })).toBeVisible();
    if (group) await shot(page, 'full');
    await screen.getByRole('button', { name: 'Leave full screen' }).click();
    await expect(screen.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await page.evaluate(() => (window as unknown as Win).fakeScreen(null));
    await expect(screen).toHaveCount(0);
    if (!group) await expect(call.getByLabel('Theo Marsh’s video')).toBeVisible();
  });
}

test('a meeting: the shared screen large above the people; sharing mine shows the notice', async ({ page }) => {
  await fakeCallVideo(page, [THEO, ...REST], ME, 'm-theo');
  await page.route(/\/src\/features\/live\/MeetingPage\.tsx/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace(/access\?\.provider === "cloudflare_realtime" && !LIVE_IS_DEMO|access\?\.provider === 'cloudflare_realtime' && !LIVE_IS_DEMO/, 'true') }); });
  await page.addInitScript((mods) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    const at = new Date().toISOString();
    localStorage.setItem('ifc-demo-live-v2', JSON.stringify({ settings: { meetingsOn: true }, meetings: [{ id: 'meet-e2e', spaceId: '', hostId: 'm-maya', title: 'Schedule read-through', description: '', startsAt: at, status: 'live', startedAt: at, endedAt: null, privateFor: ['m-maya', 'm-theo'] }] }));
  }, ON);
  await page.goto('/meetings/meet-e2e');
  await page.getByRole('button', { name: 'Join meeting' }).click();
  const room = page.getByRole('region', { name: 'Meeting video' });
  await expect(room.getByTestId('shared-screen')).toBeVisible();
  await shot(page, 'meeting');
  await page.evaluate(() => (window as unknown as Win).fakeScreen(null));
  const share = room.getByRole('button', { name: 'Share screen' });
  if (isPhone(page)) { await expect(share).toHaveCount(0); return; }
  await share.click();
  await expect(room.getByText('You are sharing your screen')).toBeVisible();
  await shot(page, 'meeting-mine');
  await room.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(room.getByText('You are sharing your screen')).toHaveCount(0);
});
