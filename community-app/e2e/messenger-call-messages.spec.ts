/**
 * Leaving a voice or video message after an unanswered call (MSG-007, switch messenger_call_messages, off), in a real browser
 * at computer and phone widths, on preview data (made-up people). The microphone and camera are drawn in the page; the
 * recording itself is the browser's own. Uploading and the data service's rules are tested in cloudflare/.
 */
import { expect, test, type Page } from '@playwright/test';

if (process.env.SHOTS7) test.use({ deviceScaleFactor: 2 });
const shot = (page: Page, name: string) => (process.env.SHOTS7 ? page.screenshot({ path: `${process.env.SHOTS7}/msg7-${name}-${isPhone(page) ? 'phone' : 'computer'}.png` }) : Promise.resolve());
const MOCK_KEY = 'ifc-demo-messenger-v1';
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const ON = { messages: true, docked_desktop_chat: true, messenger_chat_heads: true, messenger_call_messages: true };

async function open(page: Page, { modules = ON as Record<string, boolean>, busy = false, blocked = false } = {}) {
  await page.addInitScript(([mods, key, theoBusy, noMic, upright]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (theoBusy) localStorage.setItem(key, JSON.stringify({ calls: [{ id: 'other', callerId: 'm-theo', calleeId: 'm-noor', kind: 'voice', status: 'accepted', createdAt: new Date().toISOString(), answeredAt: new Date().toISOString() }], lastActive: {} }));
    const w = window as unknown as { live: MediaStreamTrack[] };
    w.live = [];
    navigator.mediaDevices.getUserMedia = async (want) => {
      if (noMic) throw new DOMException('no', 'NotAllowedError');
      const out = new MediaStream();
      if (want?.audio) {
        const a = new AudioContext(); const o = a.createOscillator(); const d = a.createMediaStreamDestination(); o.connect(d); o.start();
        out.addTrack(d.stream.getAudioTracks()[0]!);
      }
      if (want?.video) {
        const c = document.createElement('canvas'); c.width = upright ? 360 : 640; c.height = upright ? 640 : 360;
        const img = new Image(); img.src = '/src/assets/demo/person-elena-rivera.webp'; await img.decode().catch(() => undefined);
        const draw = () => { const g = c.getContext('2d')!; if (img.width) { const k = Math.max(c.width / img.width, c.height / img.height); g.drawImage(img, (c.width - img.width * k) / 2, (c.height - img.height * k) * 0.25, img.width * k, img.height * k); } else { g.fillStyle = '#a63'; g.fillRect(0, 0, c.width, c.height); } };
        draw(); setInterval(draw, 100);
        out.addTrack(c.captureStream(10).getVideoTracks()[0]!);
      }
      w.live.push(...out.getTracks());
      return out;
    };
  }, [modules, MOCK_KEY, busy, blocked, isPhone(page)] as const);
  await page.goto('/connections');
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  return page.getByRole('region', { name: /^Chat with Theo/ });
}
/** Theo's side: declines, or lets it ring out. */
const theo = (page: Page, status: 'declined' | 'missed') => page.evaluate(([k, s]) => {
  const st = JSON.parse(localStorage.getItem(k)!) as { calls: { status: string }[] };
  st.calls[st.calls.length - 1]!.status = s; localStorage.setItem(k, JSON.stringify(st));
}, [MOCK_KEY, status] as const);
const box = (page: Page) => page.getByRole('dialog', { name: 'Leave Theo Marsh a message' });
const micsOn = (page: Page) => page.evaluate(() => (window as unknown as { live: MediaStreamTrack[] }).live.filter((t) => t.readyState === 'live').length);

test('switch off: a declined call says so and closes, as before', async ({ page }) => {
  const chat = await open(page, { modules: { ...ON, messenger_call_messages: false } });
  await chat.getByRole('button', { name: /^Call Theo/ }).click();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toBeVisible();
  await theo(page, 'declined');
  await expect(page.getByText('Theo Marsh declined the call.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByRole('button', { name: 'Leave a voice message' })).toHaveCount(0);
});

test('declined: leave a voice message; play it, record again, and only Send sends it', async ({ page }) => {
  const chat = await open(page);
  await chat.getByRole('button', { name: /^Call Theo/ }).click();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toBeVisible();
  await theo(page, 'declined');
  const w = box(page);
  await expect(w.getByText('Theo Marsh declined the call.')).toBeVisible();
  for (const name of ['Leave a voice message', 'Leave a video message', 'Close']) await expect(w.getByRole('button', { name })).toBeVisible();
  await expect(w.getByText(/Calls are never recorded\. A message you record here is sent only when you press Send\./)).toBeVisible();
  await shot(page, 'choose-voice');
  await w.getByRole('button', { name: 'Leave a voice message' }).click();
  await expect(w.getByRole('timer')).toHaveText(/^0:5\d left$/);
  await page.waitForTimeout(1500);
  await shot(page, 'recording-voice');
  await w.getByRole('button', { name: 'Stop' }).click();
  await expect(w.getByText(/^Ready to send, 0:0\d long$/)).toBeVisible();
  expect(await micsOn(page)).toBe(0);
  // It really plays.
  await w.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => w.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
  await shot(page, 'review-voice');
  await expect(chat.getByRole('group', { name: /^Voice message/ })).toHaveCount(0);
  await w.getByRole('button', { name: 'Record again' }).click();
  await expect(w.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(1200);
  await w.getByRole('button', { name: 'Stop' }).click();
  await w.getByRole('button', { name: 'Send' }).click();
  await expect(w.getByText('Sent to Theo Marsh.')).toBeVisible();
  await expect(w).toHaveCount(0, { timeout: 6000 });
  const sent = chat.getByRole('group', { name: /^Voice message from You, 0:0\d$/ });
  await expect(sent).toBeVisible();
  await sent.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => sent.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
  await shot(page, 'chat-voice');
  // The Messages page: the same player, and the list says what it is.
  await chat.getByRole('link', { name: /Theo Marsh/ }).first().click();
  await expect(page.locator('main').getByRole('group', { name: /^Voice message from You/ }).first()).toBeVisible();
  if (!isPhone(page)) await expect(page.getByRole('link', { name: /Voice message/ }).or(page.getByRole('button', { name: /Voice message/ })).first()).toBeVisible();
  await shot(page, 'messages-page');
});

test('no answer to a video call: a video message keeps its shape; Discard sends nothing', async ({ page }) => {
  const chat = await open(page);
  await chat.getByRole('button', { name: /^Video call Theo/ }).click();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toBeVisible();
  await theo(page, 'missed');
  const w = box(page);
  await expect(w.getByText('Theo Marsh didn’t answer.')).toBeVisible();
  await shot(page, 'choose-video');
  await w.getByRole('button', { name: 'Leave a video message' }).click();
  await expect(w.getByLabel('Your camera')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, 'recording-video');
  await w.getByRole('button', { name: 'Stop' }).click();
  const mine = w.getByLabel('Your recording');
  await expect(mine).toBeVisible();
  await shot(page, 'review-video');
  const seen = await mine.evaluate((v: HTMLVideoElement) => ({ fit: getComputedStyle(v).objectFit, upright: v.videoHeight > v.videoWidth }));
  expect(seen).toEqual({ fit: 'contain', upright: isPhone(page) });
  const inside = (await w.boundingBox())!;
  for (const name of ['Send', 'Record again', 'Discard', 'Close']) {
    const b = (await w.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(b.y + b.height, name).toBeLessThanOrEqual(inside.y + inside.height);
  }
  await w.getByRole('button', { name: 'Discard' }).click();
  await expect(w.getByRole('button', { name: 'Leave a video message' })).toBeVisible();
  await expect(chat.getByRole('button', { name: /^Play: Video message/ })).toHaveCount(0);
  await w.getByRole('button', { name: 'Leave a video message' }).click();
  await expect(w.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(1200);
  await w.getByRole('button', { name: 'Stop' }).click();
  await expect(w.getByLabel('Your recording')).toBeVisible();
  await w.getByRole('button', { name: 'Send' }).click();
  await expect(w).toHaveCount(0, { timeout: 8000 });
  const sent = chat.getByRole('button', { name: /^Play: Video message from You/ });
  await expect(sent).toBeVisible();
  const b = (await sent.boundingBox())!;
  expect(b.height > b.width).toBe(isPhone(page));
  await sent.click();
  const playing = chat.getByLabel(/^Video message from You/);
  await expect.poll(() => playing.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
  await shot(page, 'chat-video');
});

test('busy: the same choice at once, and Close closes it', async ({ page }) => {
  const chat = await open(page, { busy: true });
  await chat.getByRole('button', { name: /^Call Theo/ }).click();
  const w = box(page);
  await expect(w.getByText('Theo Marsh is on another call.')).toBeVisible();
  await w.getByRole('button', { name: 'Close' }).click();
  await expect(w).toHaveCount(0);
});

test('it stops by itself after 60 seconds; a blocked microphone is explained', async ({ page }) => {
  await page.clock.install();
  const chat = await open(page, { busy: true });
  await chat.getByRole('button', { name: /^Call Theo/ }).click();
  const w = box(page);
  await w.getByRole('button', { name: 'Leave a voice message' }).click();
  // Counting down: the browser's recorder really has started.
  await expect(w.getByRole('timer')).toHaveText(/^0:5[0-8] left$/, { timeout: 10_000 });
  await page.clock.fastForward(61_000);
  await expect(w.getByText('Ready to send, 1:00 long')).toBeVisible();
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await w.getByRole('button', { name: 'Record again' }).click();
  await expect(w.getByRole('alert')).toHaveText('Your camera or microphone is blocked. Allow it in the browser and try again.');
  await expect(w.getByRole('button', { name: 'Leave a voice message' })).toBeVisible();
});
