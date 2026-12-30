/**
 * Live's video frame (LIVE-003), at computer and phone widths, on preview data: the frame is dark in every theme, so its
 * title, note and icon must be light in every theme. The owner found "Your camera" near black on black on a light theme.
 * Checked for the host's camera, a viewer's camera and the meeting room's join card. Also the Go live window with the
 * camera not connected. With SHOTS=<dir> it saves screenshots (deviceScaleFactor 2).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;
const now = () => new Date().toISOString();

async function open(page: Page, path: string, theme: 'light' | 'dark', account = 'member', palette?: string) {
  await page.addInitScript(([t, who, at, pal]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: who, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { member_themes: Boolean(pal) } }));
    const mine = { theme: t };
    localStorage.setItem('ifc-demo-settings-v1', JSON.stringify({ state: { byMember: { 'm-maya': mine, 'm-joseph': mine } }, version: 0 }));
    if (pal) localStorage.setItem('ifc-member-themes-v1', JSON.stringify({ state: { byMember: { 'm-maya': pal } }, version: 0 }));
    const cam = { spaceId: 'space-crew', kind: 'camera', provider: 'cloudflare_stream', description: '', status: 'live', startedAt: at, endedAt: null, link: null, replayUrl: null, resourceId: null };
    localStorage.setItem('ifc-demo-live-v2', JSON.stringify({
      sessions: [{ ...cam, id: 'cam-mine', hostId: 'm-maya', title: 'Dailies from the diner set' }, { ...cam, id: 'cam-theirs', hostId: 'm-theo', title: 'Sound check with Theo' }],
      settings: { meetingsOn: true },
      meetings: [{ id: 'meet-1', spaceId: 'space-crew', hostId: 'm-maya', title: 'Script table read', description: '', startsAt: at, status: 'live', startedAt: at, endedAt: null }],
    }));
  }, [theme, account, now(), palette ?? ''] as const);
  await page.goto(path);
}

/** Contrast of an element's text colour with the lightest colour of the frame's gradient (#2a2118), the harder case. */
const contrast = (el: Locator) => el.evaluate((node) => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const lum = (css: string) => {
    ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [a, b] = [lum(getComputedStyle(node).color), lum('#2a2118')];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});

for (const theme of ['light', 'dark'] as const) {
  for (const [path, title, shot] of [
    ['/live/cam-mine', 'Your camera', 'host'], ['/live/cam-theirs', 'Camera stream', 'viewer'], ['/meetings/meet-1', 'Join on video', 'meeting'],
  ] as const) {
    test(`${theme} theme: "${title}" and its note are readable on the dark frame`, async ({ page }, info) => {
      await open(page, path, theme);
      const heading = page.getByRole('main').getByText(title, { exact: true });
      await expect(heading).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const frame = heading.locator('..');
      await expect(frame.getByRole('status')).toBeVisible();
      // Nothing is cut off: the frame grows with its words and button.
      const [box, last] = [(await frame.locator('..').boundingBox())!, (await frame.locator('> *').last().boundingBox())!];
      expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height);
      if (SHOTS) await heading.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/live3-${shot}-${theme}-${info.project.name}.png` });
      expect(await contrast(heading)).toBeGreaterThanOrEqual(7);
      expect(await contrast(frame.getByRole('status'))).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(frame.locator('svg').first())).toBeGreaterThanOrEqual(3);
    });
  }

  test(`${theme} theme: Go live offers the link while the camera isn't connected`, async ({ page }, info) => {
    await open(page, '/spaces/crew-call', theme, 'admin');
    await page.getByRole('button', { name: 'Go live' }).click();
    const dialog = page.getByRole('dialog', { name: /Go live in/ });
    await expect(dialog.getByText(/Going live from your camera isn’t set up yet/)).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /From my camera/ })).toBeDisabled();
    await expect(dialog.getByRole('radio', { name: 'A stream or meeting link', exact: true })).toBeChecked();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/live3-golive-${theme}-${info.project.name}.png` });
  });
}

test('a light member theme (Daylight) keeps the frame readable too', async ({ page }) => {
  await open(page, '/live/cam-mine', 'dark', 'member', 'daylight');
  const heading = page.getByRole('main').getByText('Your camera', { exact: true });
  await expect(heading).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.palette)).toBe('daylight');
  expect(await contrast(heading)).toBeGreaterThanOrEqual(7);
});
