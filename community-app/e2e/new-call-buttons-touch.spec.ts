/**
 * Taps reach the new buttons (MSG-007, MSG-005, REC-001) with the phone and tablet layout on, after DOCK-001 found a photo's
 * enlarged tap area lying over a whole window: leaving a voice or video message, the players in the chat, a shared screen's
 * buttons in a call, and the answers about recording a meeting. Real taps, on preview data (made-up people).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fakeCallVideo } from './fakeCallVideo';

const ON = { mobile_layout_v2: true, messages: true, docked_desktop_chat: true, messenger_chat_heads: true, messenger_group_calls: true, messenger_call_messages: true, messenger_screen_share: true, realtime_video: true, live: true, meeting_recording: true, online_dots: true };
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'upright tablet', width: 820, height: 1180 },
  { name: 'sideways tablet', width: 1180, height: 820 },
];
const CALLS = 'ifc-demo-messenger-v1';
const THEO = { id: 'm-theo', name: 'Theo Marsh', photo: 'person-ethan-brooks' };
const AMARA = { id: 'm-amara', name: 'Amara Blake', photo: 'person-nia-thompson' };

/** Every control in it that can be pressed is the topmost thing at its own middle; names the ones that aren't. */
async function allReachable(within: Locator) {
  const covered = await within.evaluate((root) => [...root.querySelectorAll<HTMLElement>('button, a[href], [role="tab"], input, textarea')].filter((el) => {
    const r = el.getBoundingClientRect();
    if ((el as HTMLButtonElement).disabled || r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || !el.checkVisibility()) return false;
    const x = r.x + r.width / 2; const y = r.y + r.height / 2;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); const b = p.getBoundingClientRect(); if (o.overflowY !== 'visible' && (y < b.top || y > b.bottom)) return false; }
    const hit = document.elementFromPoint(x, y);
    return !hit || !(el.contains(hit) || hit.contains(el) && getComputedStyle(el).display === 'contents');
  }).map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName));
  expect(covered).toEqual([]);
}

async function start(page: Page, storage: Record<string, unknown> = {}) {
  await page.addInitScript(([mods, more]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    for (const [k, v] of Object.entries(more)) localStorage.setItem(k, JSON.stringify(v));
  }, [ON, storage] as const);
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, actionTimeout: 8_000 });
    test.skip(() => test.info().project.name !== 'phone', 'sizes are set here; once is enough');

    test('leaving a voice and a video message, and playing them in the chat', async ({ page }) => {
      test.setTimeout(60_000);
      await start(page);
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async (want) => {
          const out = new MediaStream();
          if (want?.audio) { const a = new AudioContext(); const o = a.createOscillator(); const d = a.createMediaStreamDestination(); o.connect(d); o.start(); out.addTrack(d.stream.getAudioTracks()[0]!); }
          if (want?.video) { const c = document.createElement('canvas'); c.width = 360; c.height = 640; const g = c.getContext('2d')!; setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 60% 45%)`; g.fillRect(0, 0, 360, 640); }, 100); out.addTrack(c.captureStream(10).getVideoTracks()[0]!); }
          return out;
        };
      });
      await page.goto('/connections');
      await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).tap();
      const chat = page.getByRole('region', { name: /^Chat with Theo/ });
      const box = page.getByRole('dialog', { name: 'Leave Theo Marsh a message' });
      // The message box and Send stand clear of the tab bar (the bar used to lie over them).
      await chat.getByPlaceholder('Aa').tap();
      await chat.getByPlaceholder('Aa').fill('Tapping works');
      await chat.getByRole('button', { name: 'Send', exact: true }).tap();
      await expect(chat.getByText('Tapping works')).toBeVisible();
      for (const [kind, call] of [['voice', /^Call Theo/], ['video', /^Video call Theo/]] as const) {
        await allReachable(chat);
        await chat.getByRole('button', { name: call }).tap();
        const ringing = page.getByRole('dialog', { name: /^Call with Theo/ });
        await expect(ringing).toBeVisible();
        await allReachable(ringing);
        await page.evaluate((k) => { const st = JSON.parse(localStorage.getItem(k)!) as { calls: { status: string }[] }; st.calls.at(-1)!.status = 'missed'; localStorage.setItem(k, JSON.stringify(st)); }, CALLS);
        await expect(box.getByRole('button', { name: `Leave a ${kind} message` })).toBeVisible();
        await allReachable(box);
        await box.getByRole('button', { name: `Leave a ${kind} message` }).tap();
        await expect(box.getByRole('timer')).toBeVisible();
        await page.waitForTimeout(1200);
        await allReachable(box);
        await box.getByRole('button', { name: 'Stop' }).tap();
        await expect(box.getByRole('button', { name: 'Send' })).toBeVisible();
        await allReachable(box);
        await box.getByRole('button', { name: 'Record again' }).tap();
        await expect(box.getByRole('timer')).toBeVisible();
        await page.waitForTimeout(1200);
        await box.getByRole('button', { name: 'Stop' }).tap();
        await box.getByRole('button', { name: 'Send' }).tap();
        await expect(box).toHaveCount(0, { timeout: 8_000 });
      }
      await chat.getByRole('group', { name: /^Voice message from You/ }).getByRole('button', { name: 'Play' }).tap();
      await expect.poll(() => chat.locator('audio').first().evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
      await chat.getByRole('button', { name: /^Play: Video message from You/ }).tap();
      await expect.poll(() => chat.getByLabel(/^Video message from You/).evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
    });

    test('a call while someone shares their screen: full screen, the call’s buttons, hang up', async ({ page }) => {
      await fakeCallVideo(page, [THEO], { photo: 'person-jasmine-allen' }, 'm-theo');
      const at = new Date().toISOString();
      await start(page, { [CALLS]: { calls: [{ id: 'call-e2e-t', callerId: 'm-theo', calleeId: 'm-maya', kind: 'video', status: 'ringing', createdAt: at, answeredAt: null, endedAt: null }], lastActive: {} } });
      await page.goto('/connections');
      await page.getByRole('alertdialog', { name: /is calling/ }).getByRole('button', { name: 'Accept' }).tap();
      const call = page.getByRole('dialog', { name: /^Call with Theo/ });
      await expect(call.getByTestId('shared-screen')).toBeVisible();
      await allReachable(call);
      await call.getByRole('button', { name: 'Full screen' }).tap();
      await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
      await page.evaluate(() => document.exitFullscreen());
      await call.getByRole('button', { name: 'Mute' }).tap();
      await expect(call.getByRole('button', { name: 'Unmute' })).toBeVisible();
      await call.getByRole('button', { name: 'Hang up' }).tap();
      await expect(call).toHaveCount(0, { timeout: 8_000 });
    });

    test('a meeting: the answers about recording it, and stopping it', async ({ page }) => {
      await fakeCallVideo(page, [THEO, AMARA], { photo: 'person-jasmine-allen' });
      await page.route(/\/src\/features\/live\/MeetingPage\.tsx/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace(/access\?\.provider === ["']cloudflare_realtime["'] && !LIVE_IS_DEMO/, 'true') }); });
      const at = new Date().toISOString();
      await start(page, { 'ifc-demo-live-v2': { settings: { meetingsOn: true, meetingProvider: 'cloudflare_realtime' }, meetings: [{ id: 'meet-e2e', spaceId: '', hostId: 'm-theo', title: 'Schedule read-through', description: '', startsAt: at, status: 'live', startedAt: at, endedAt: null, privateFor: ['m-maya', 'm-theo'] }] } });
      await page.goto('/meetings/meet-e2e');
      const room = page.getByRole('region', { name: 'Meeting video' });
      await room.getByRole('button', { name: 'Join meeting' }).tap();
      await expect(room.getByRole('button', { name: 'Leave' })).toBeVisible();
      const news = (over: object) => page.evaluate((n) => (window as unknown as { fakeRecording(n: object): void }).fakeRecording(n), { id: 'r1', status: 'asking', isHost: false, host: 'Theo Marsh', agreed: false, keepDays: 30, ...over });
      const asked = () => page.evaluate(() => (window as unknown as { asked?: number }).asked ?? 0);
      for (const [name, state] of [['I agree', {}], ['I don’t agree', {}], ['I changed my mind', { agreed: true }], ['I changed my mind, stop recording', { status: 'recording', agreed: true }]] as const) {
        await news(state);
        const before = await asked();
        const button = room.getByRole('button', { name, exact: true });
        await button.scrollIntoViewIfNeeded();
        await button.tap();
        await expect.poll(asked).toBeGreaterThan(before);
      }
      await expect(room.getByTestId('rec-sign')).toBeVisible();
    });
  });
}
