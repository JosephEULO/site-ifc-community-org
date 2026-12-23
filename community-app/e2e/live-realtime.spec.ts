/**
 * Live from the camera over Cloudflare Realtime (LIVE-004), at computer and phone widths. The video service is a relay
 * inside the page, so the host's and the viewer's code run real WebRTC in this browser with nothing sent anywhere. This
 * shows the connecting, the picture's shape and the sound button; it says nothing about Cloudflare, real networks, or a
 * real iPhone. With SHOTS=<dir> it saves screenshots (deviceScaleFactor 2).
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/live4-${name}-${test.info().project.name}.png` }); };

async function open(page: Page, path: string, account: string, how: { size?: [number, number]; reply?: Record<string, unknown>; replay?: boolean; beat?: Record<string, unknown> } = {}) {
  await page.route(/\/src\/core\/live\/index\.ts/, async (route) => {
    const r = await route.fetch();
    const body = (await r.text())
      .replace(/export function cameraAdapter\(\)\s*\{/, 'export function cameraAdapter() { return globalThis.__cam;')
      .replace(/liveRealtimeCall = async \(body\) =>/, 'liveRealtimeCall = async (body) => globalThis.__live(body); const unusedCall = async (body) =>');
    expect(body).toContain('__cam'); expect(body).toContain('__live');
    await route.fulfill({ response: r, body });
  });
  await page.addInitScript(({ account: who, how: h, at }) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: who, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: { realtime_video: true } }));
    const cam = { spaceId: 'space-crew', kind: 'camera', provider: 'cloudflare_realtime', description: '', status: 'live', startedAt: at, endedAt: null, link: null, replayUrl: null, resourceId: null };
    localStorage.setItem('ifc-demo-live-v2', JSON.stringify({ settings: { cameraOn: true, cameraProvider: 'cloudflare_realtime' }, sessions: [
      { ...cam, id: 'cam-mine', hostId: 'm-maya', title: 'Dailies from the diner set' }, { ...cam, id: 'cam-theirs', hostId: 'm-theo', title: 'Sound check with Theo' }] }));

    const w = window as unknown as Record<string, unknown>;
    const canvas = document.createElement('canvas'); [canvas.width, canvas.height] = h.size ?? [1280, 720];
    w.canvas = canvas;
    const pic = new Image(); pic.src = '/src/assets/demo/person-ethan-brooks.webp'; pic.onerror = () => { pic.dataset.bad = '1'; };
    let angle = 0;
    setInterval(() => {
      const c = canvas.getContext('2d')!; c.fillStyle = '#5b4630'; c.fillRect(0, 0, canvas.width, canvas.height);
      if (pic.complete && pic.naturalWidth) { const k = Math.max(canvas.width / pic.width, canvas.height / pic.height); c.drawImage(pic, (canvas.width - pic.width * k) / 2, (canvas.height - pic.height * k) * 0.25, pic.width * k, pic.height * k); }
      // A circle: if the picture were stretched, it wouldn't look round.
      c.strokeStyle = '#ffd080'; c.lineWidth = 8; c.beginPath(); c.arc(140, 140, 80, angle, angle + 5.8); c.stroke(); angle += 0.2;
    }, 60);
    const source = () => { const s = canvas.captureStream(15); const a = new AudioContext(); const o = a.createOscillator(); const d = a.createMediaStreamDestination(); o.connect(d); o.start(); s.addTrack(d.stream.getAudioTracks()[0]!); return s; };
    navigator.mediaDevices.getUserMedia = async (c) => { w.asked = c; return source(); };

    const settled = (pc: RTCPeerConnection) => new Promise<void>((r) => { if (pc.iceGatheringState === 'complete') r(); else { pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); }); setTimeout(r, 1500); } });
    const calls: string[] = []; w.calls = calls;
    let sent: MediaStream | null = null; let out: RTCPeerConnection | null = null;
    const got = document.createElement('video'); got.muted = true; got.autoplay = true; w.got = got;
    const ok = (body: Record<string, unknown> = {}) => ({ status: 200, body });
    w.__cam = {
      name: 'test', connected: true, label: '', finish: async () => {}, meetingJoin: async () => ({ ok: false, error: '' }),
      join: async (id: string) => ({ ok: true, role: id === 'cam-mine' ? 'host' : 'viewer', credentials: { kind: 'realtime', sessionId: id, role: id === 'cam-mine' ? 'host' : 'viewer', replay: h.replay ?? false } }),
      replayUpload: async () => { calls.push('replay-upload'); return { ok: false, error: '' }; },
    };
    w.__live = async (body: Record<string, unknown>) => {
      calls.push(String(body.action));
      if (h.reply && body.action === 'watch') return h.reply;
      if (body.action === 'publish') {
        const pc = new RTCPeerConnection(); const s = new MediaStream();
        pc.addEventListener('track', (e) => { s.addTrack(e.track); got.srcObject = s; void got.play(); });
        await pc.setRemoteDescription(body.offer as RTCSessionDescriptionInit);
        await pc.setLocalDescription(await pc.createAnswer()); await settled(pc);
        return ok({ sessionDescription: { type: 'answer', sdp: pc.localDescription!.sdp } });
      }
      if (body.action === 'watch') {
        sent ??= source(); out = new RTCPeerConnection(); w.out = out;
        sent.getTracks().forEach((t) => out!.addTransceiver(t, { direction: 'sendonly' }));
        await out.setLocalDescription(await out.createOffer()); await settled(out);
        return ok({ sessionDescription: { type: 'offer', sdp: out.localDescription!.sdp }, iceServers: [] });
      }
      if (body.action === 'answer') { await out!.setRemoteDescription(body.answer as RTCSessionDescriptionInit); return ok(); }
      if (body.action === 'beat') return ok(h.beat ?? {});
      return ok();
    };
  }, { account, how, at: new Date().toISOString() });
  await page.goto(path);
}
const picture = (page: Page) => page.getByLabel(/Sound check with Theo/).and(page.locator('video'));
/** The frame on screen against the picture inside it: the same shape means nothing stretched, cropped or boxed in. */
const shapes = (page: Page) => picture(page).evaluate((v: HTMLVideoElement) => { const r = v.getBoundingClientRect(); return { frame: r.width / r.height, picture: v.videoWidth / v.videoHeight, width: r.width, height: r.height, fits: document.documentElement.scrollWidth <= window.innerWidth }; });

test('a viewer sees a phone’s upright picture whole, taps for sound, and follows when the phone is turned', async ({ page }) => {
  // As on an iPhone: no sound until someone taps (this test browser would let it play).
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play; let tapped = false;
    document.addEventListener('click', () => { tapped = true; }, true);
    HTMLMediaElement.prototype.play = function playAfterTap() { return tapped || this.muted ? play.call(this) : Promise.reject(new DOMException('A tap is needed first.', 'NotAllowedError')); };
  });
  await open(page, '/live/cam-theirs', 'member', { size: [720, 1280] });
  await expect(picture(page)).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await shapes(page)).picture, { timeout: 15_000 }).toBeCloseTo(0.5625, 1);
  await expect.poll(async () => { const s = await shapes(page); return Math.abs(s.frame - s.picture); }).toBeLessThan(0.02);
  const up = await shapes(page);
  expect(up.fits).toBe(true);
  expect(up.height).toBeLessThanOrEqual(page.viewportSize()!.height * 0.81);
  const sound = page.getByRole('button', { name: 'Tap for sound' });
  await expect(sound).toBeVisible();
  await expect(sound).toBeInViewport();
  await page.waitForTimeout(800);
  await shot(page, 'viewer-upright');
  await sound.click();
  await expect(sound).toBeHidden();
  expect(await picture(page).evaluate((v: HTMLVideoElement) => [v.muted, v.paused])).toEqual([false, false]);

  await page.evaluate(() => { const c = (window as unknown as { canvas: HTMLCanvasElement }).canvas; c.width = 1280; c.height = 720; });
  await expect.poll(async () => (await shapes(page)).frame, { timeout: 15_000 }).toBeCloseTo(16 / 9, 1);
  await page.waitForTimeout(500);
  await shot(page, 'viewer-wide');
  // Leaving the page gives the seat back.
  await page.getByRole('link', { name: /Crew/ }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls.at(-1))).toBe('leave');
});

test('when the connection breaks, the viewer connects again by itself', async ({ page }) => {
  await open(page, '/live/cam-theirs', 'member');
  await expect(picture(page)).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await shapes(page)).picture, { timeout: 15_000 }).toBeCloseTo(16 / 9, 1);
  // The network comes back after a change: the page asks for a new connection, and the picture moves on.
  await page.evaluate(() => { (window as unknown as { out: RTCPeerConnection }).out.close(); window.dispatchEvent(new Event('online')); });
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls.filter((c) => c === 'answer').length), { timeout: 15_000 }).toBe(2);
  const time = () => picture(page).evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect(page.getByText('Reconnecting…')).toBeHidden({ timeout: 10_000 });
  const before = await time();
  await expect.poll(time, { timeout: 10_000 }).toBeGreaterThan(before);
});

for (const [name, reply, words] of [
  ['full', { status: 403, body: { full: true } }, /Every place is taken right now/],
  ['waiting', { status: 200, body: { waiting: true } }, /camera isn’t on yet/],
  ['used-up', { status: 403, body: { atCap: true } }, /This month’s Live video is used up/],
] as const) {
  test(`says plainly why there is no picture: ${name}`, async ({ page }) => {
    await open(page, '/live/cam-theirs', 'member', { reply });
    await expect(page.getByText(words)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Message the chat')).toBeVisible();
    await shot(page, name);
  });
}

test('the host’s upright picture goes out whole, with who is watching; nothing is recorded without a place to keep it', async ({ page }) => {
  await open(page, '/live/cam-mine', 'member', { size: [720, 1280], beat: { viewers: 12, viewerLimit: 100, nearLimit: true, liveGb: 325, liveCap: 400 } });
  await expect(page.getByText(/isn’t recorded, so there will be no replay/)).toBeVisible({ timeout: 15_000 });
  await shot(page, 'host-ready');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByText('12 people watching. Room for 100.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/running low: 325 of 400 GB/)).toBeVisible();
  // What arrives on the other side has the camera's own shape.
  await expect.poll(() => page.evaluate(() => { const v = (window as unknown as { got: HTMLVideoElement }).got; return v.videoWidth / v.videoHeight; }), { timeout: 15_000 }).toBeCloseTo(0.5625, 1);
  const mine = page.locator('video[aria-label="Your camera"]');
  await expect.poll(() => mine.evaluate((v: HTMLVideoElement) => { const r = v.getBoundingClientRect(); return Math.abs(r.width / r.height - v.videoWidth / v.videoHeight); })).toBeLessThan(0.02);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.waitForTimeout(500);
  await shot(page, 'host-live');
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await expect(page.getByText(/The broadcast has stopped/)).toBeVisible();
  const calls = await page.evaluate(() => (window as unknown as { calls: string[] }).calls);
  expect(calls).toContain('stop'); expect(calls).not.toContain('replay-upload');
});

test('the Super Admin picks Cloudflare Realtime and sets Live’s own limits', async ({ page }) => {
  await open(page, '/admin?tab=live', 'admin');
  await expect(page.getByText('Live video this month (estimate)')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel(/Live’s monthly limit/)).toHaveValue('400');
  await expect(page.getByLabel(/Most people watching one Live/)).toHaveValue('100');
  await page.getByLabel(/Live’s monthly limit/).scrollIntoViewIfNeeded();
  await shot(page, 'settings');
  await page.getByLabel(/Most people watching one Live/).fill('50');
  await page.getByRole('button', { name: 'Save Live settings' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
});
