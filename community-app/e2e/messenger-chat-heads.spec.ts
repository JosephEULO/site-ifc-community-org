/**
 * Messenger chat heads and one-to-one calls (MSG-001, switch messenger_chat_heads, off) in a real browser, at computer and
 * phone widths, on preview data (made-up people): off, the docked chat is as before; on, the window's four icons, minimise
 * into a round bubble that reopens the chat as left, close removing window and bubble, an outgoing call ("Calling…"), and
 * an incoming call that rings with Accept and Decline.
 */
import { expect, test, type Page } from '@playwright/test';
import { fakeCallVideo } from './fakeCallVideo';

if (process.env.SHOTS || process.env.SHOTS4) test.use({ deviceScaleFactor: 2 });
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

/** Real pointer input: a mouse on a computer, a finger (Chrome's own touch events) on a phone. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const steps = 12;
  const at = (i: number) => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
  if (!isPhone(page)) {
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(at(i).x, at(i).y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await touch('touchStart', from);
  for (let i = 1; i <= steps; i++) await touch('touchMove', at(i));
  await touch('touchEnd');
  await cdp.detach();
}
const settled = async (page: Page) => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); };

test('the call window moves: dragged by its top, never off screen, by keyboard, put back, and centred again next call (MSG-004)', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, ON);
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  const win = page.getByRole('region', { name: /^Chat with Theo/ });
  await win.getByRole('button', { name: /^Video call Theo/ }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect(call).toBeVisible();
  const box = async () => { await settled(page); return (await call.boundingBox())!; };
  const view = page.viewportSize()!;
  const inside = (b: { x: number; y: number; width: number; height: number }, v = view) => {
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(v.width); expect(b.y + b.height).toBeLessThanOrEqual(v.height);
  };
  const centred = (b: { x: number; y: number; width: number; height: number }, v = view) => {
    expect(Math.abs(b.x + b.width / 2 - v.width / 2)).toBeLessThanOrEqual(8);
    expect(Math.abs(b.y + b.height / 2 - v.height / 2)).toBeLessThanOrEqual(8);
  };
  const shot = async (name: string) => { if (process.env.SHOTS4) await page.screenshot({ path: `${process.env.SHOTS4}-${name}-${isPhone(page) ? 'phone' : 'computer'}.png` }); };
  const start = await box();
  centred(start);
  await shot('opened');
  const scrolled = () => page.evaluate(() => window.scrollY);
  const scrollBefore = await scrolled();

  // Up and to the left, from the empty part of the top area.
  await drag(page, { x: start.x + 60, y: start.y + 40 }, { x: start.x + 60 - (isPhone(page) ? 10 : 200), y: start.y + 40 - 90 });
  let b = await box();
  expect(Math.round(b.y - start.y)).toBe(-90);
  expect(Math.round(b.x - start.x)).toBe(isPhone(page) ? -10 : -200);
  await shot('moved');

  // Far past the corner: it stops at the edge, whole.
  await drag(page, { x: b.x + 60, y: b.y + 40 }, { x: view.width - 2, y: view.height - 2 });
  b = await box();
  inside(b);
  expect(view.width - (b.x + b.width)).toBeLessThanOrEqual(9);
  if (!isPhone(page)) expect(view.height - (b.y + b.height)).toBeLessThanOrEqual(9);
  expect(await scrolled()).toBe(scrollBefore);
  await shot('corner');

  // A drag that starts on a button does nothing.
  const mute = (await call.getByRole('button', { name: 'Mute' }).boundingBox())!;
  await drag(page, { x: mute.x + 20, y: mute.y + 20 }, { x: mute.x - 60, y: mute.y - 120 });
  expect(await box()).toEqual(b);

  // Turning the phone (or making the window smaller) keeps it whole on screen.
  const turned = isPhone(page) ? { width: 844, height: 600 } : { width: 700, height: 620 };
  await page.setViewportSize(turned);
  await expect(async () => inside(await box(), turned)).toPass();
  await page.setViewportSize(view);

  // Keyboard: arrow keys on the labelled handle, Enter puts it back.
  const handle = call.getByRole('button', { name: 'Move the call window' });
  await handle.focus();
  await page.keyboard.press('Enter');
  centred(await box());
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  b = await box();
  expect(Math.round(b.y - start.y)).toBe(-32);
  // Double click, or double tap, on the handle.
  const h = (await handle.boundingBox())!;
  const mid = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  if (isPhone(page)) { await page.touchscreen.tap(mid.x, mid.y); await page.touchscreen.tap(mid.x, mid.y); } else await page.mouse.dblclick(mid.x, mid.y);
  centred(await box());

  // Moved for this call only: the next one opens in the middle again.
  await page.keyboard.press('Shift+ArrowUp');
  await call.getByRole('button', { name: 'Hang up' }).click();
  await expect(call).toHaveCount(0, { timeout: 6000 });
  await win.getByRole('button', { name: /^Video call Theo/ }).click();
  await expect(call).toBeVisible();
  centred(await box());
});

test('the video call window is 16:9 on a computer and upright on phones and tablets, sideways too (MSG-004)', async ({ page }) => {
  await signIn(page, ON);
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  await page.getByRole('region', { name: /^Chat with Theo/ }).getByRole('button', { name: /^Video call Theo/ }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect(call).toBeVisible();
  const touch = isPhone(page);
  const own = page.viewportSize()!;
  const sizes = touch
    // Touch emulation: the main input is a finger, so a tablet stays upright although it is as wide as a laptop.
    ? [{ ...own, ratio: 22 / 34, name: 'upright' }, { width: 844, height: 390, ratio: 22 / 34, name: 'sideways' },
      { width: 820, height: 1180, ratio: 22 / 34, name: 'tablet-upright' }, { width: 1180, height: 820, ratio: 22 / 34, name: 'tablet-sideways' }]
    : [{ ...own, ratio: 16 / 9, name: '1280' }, { width: 1024, height: 640, ratio: 16 / 9, name: '1024' }, { width: 1024, height: 420, ratio: 16 / 9, name: 'short' }];
  for (const s of sizes) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await settled(page);
    const b = (await call.boundingBox())!;
    expect(Math.abs(b.width / b.height / s.ratio - 1)).toBeLessThanOrEqual(0.01);
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(s.width); expect(b.y + b.height).toBeLessThanOrEqual(s.height);
    if (s.name === '1280') expect(Math.round(b.width)).toBe(800);
    if (['upright', 'tablet-upright', 'tablet-sideways'].includes(s.name)) expect([Math.round(b.width), Math.round(b.height)]).toEqual([352, 544]);
    const mine = (await call.getByText('Your camera').locator('..').boundingBox())!;
    if (touch) expect(mine.height).toBeGreaterThan(mine.width);
    else expect(Math.abs(mine.width / mine.height / (16 / 9) - 1)).toBeLessThanOrEqual(0.03);
    // Everything over the picture is inside the window and not on top of anything else.
    const parts = [call.getByText('Theo Marsh'), call.getByText('Calling…'), call.getByRole('button', { name: 'Hang up' }), call.getByText('Calls are never recorded.')];
    let below = b.y;
    for (const part of parts) { const p = (await part.boundingBox())!; expect(p.y).toBeGreaterThanOrEqual(below - 1); below = p.y + p.height; }
    expect(below).toBeLessThanOrEqual(b.y + b.height);
    if (process.env.SHOTS4) await page.screenshot({ path: `${process.env.SHOTS4}-ratio-${touch ? 'phone' : 'computer'}-${s.name}.png` });
  }
});

test('a voice call window stays where it is: no move handle (MSG-004)', async ({ page }) => {
  await signIn(page, ON);
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  await page.getByRole('region', { name: /^Chat with Theo/ }).getByRole('button', { name: /^Call Theo/ }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect(call).toBeVisible();
  await expect(call.getByRole('button', { name: 'Move the call window' })).toHaveCount(0);
  const start = (await call.boundingBox())!;
  await drag(page, { x: start.x + 60, y: start.y + 40 }, { x: start.x + 60, y: start.y - 60 });
  await settled(page);
  expect(await call.boundingBox()).toEqual(start);
  // Sideways on a phone, and in a short browser window, the whole window and its buttons stay on screen.
  for (const [width, height] of [[844, 390], [568, 320], [1024, 480]] as const) {
    await page.setViewportSize({ width, height });
    await settled(page);
    const box = (await call.boundingBox())!;
    expect(box.y, `${width}x${height}`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    for (const name of ['Mute', 'Hang up']) await expect(call.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    await expect(call.getByText('Theo Marsh')).toBeInViewport({ ratio: 1 });
    if (process.env.SHOTS && height === 390) await page.screenshot({ path: `${process.env.SHOTS}-voice-sideways.png` });
  }
});

/** Counts what the real browser plays: every sound started and not yet stopped, in this tab. */
const spySound = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { playing: number; started: number; rounds: number[] };
  w.playing = 0; w.started = 0; w.rounds = [];
  const { start, stop } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function (...a: []) { w.playing++; w.started++; w.rounds.push(this.buffer!.duration); return start.apply(this, a); };
  AudioBufferSourceNode.prototype.stop = function (...a: []) { w.playing--; return stop.apply(this, a); };
});
const playing = (page: Page) => page.evaluate(() => (window as unknown as { playing: number }).playing);
/** The length in seconds of each sound started: 4.2 is the Collective's ringtone, 3.2 the tone used without it. */
const rounds = (page: Page) => page.evaluate(() => (window as unknown as { rounds: number[] }).rounds.map((s) => Math.round(s * 1000) / 1000));

test('an incoming call rings with sound; Silence stops the sound but not the call; Accept is quiet (MSG-004)', async ({ page }) => {
  await spySound(page);
  await signIn(page, ON, 'video');
  await page.mouse.click(5, 5);
  const ring = page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => playing(page)).toBe(1);
  expect(await rounds(page)).toEqual([4.2]);
  await expect.poll(() => page.title()).toBe('Theo Marsh is calling');
  if (process.env.SHOTS4) await page.screenshot({ path: `${process.env.SHOTS4}-incoming-${isPhone(page) ? 'phone' : 'computer'}.png` });
  await ring.getByRole('button', { name: 'Silence' }).click();
  await expect(ring.getByText('Sound off. The call is still ringing.')).toBeVisible();
  expect(await playing(page)).toBe(0);
  expect((await stored(page)).calls[0]?.status).toBe('ringing');
  await ring.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('dialog', { name: /^Call with Theo/ })).toBeVisible();
  expect(await playing(page)).toBe(0);
  await expect.poll(() => page.title()).not.toContain('is calling');
});

test('without the ringtone file the call still rings, with the browser\'s own tone (MSG-004)', async ({ page }) => {
  await page.route('**/audio/calls/**', (r) => r.fulfill({ status: 404, body: 'gone' }));
  await spySound(page);
  await signIn(page, ON, 'voice');
  await page.mouse.click(5, 5);
  const ring = page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => playing(page)).toBe(1);
  expect(await rounds(page)).toEqual([3.2]);
  await ring.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => playing(page)).toBe(0);
});

test('the ringtone file, decoded in a real browser, repeats without a gap or a click (MSG-004)', async ({ page }) => {
  await signIn(page, ON);
  const r = await page.evaluate(async () => {
    const path = '/src/features/messenger/ringTones.ts';
    const { oneRound, RING_FILE } = await import(/* @vite-ignore */ path) as typeof import('../src/features/messenger/ringTones');
    const answer = await fetch(RING_FILE);
    const bytes = await answer.arrayBuffer();
    const size = bytes.byteLength;
    const file = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(bytes);
    const s = oneRound(file.getChannelData(0), 44100);
    let step = 0; for (let i = 1; i < 60; i++) step = Math.max(step, Math.abs(s[s.length - i]!));
    return { size, seconds: s.length / 44100, peak: s.reduce((m, v) => Math.max(m, Math.abs(v)), 0), firstLoud: s.findIndex((v) => Math.abs(v) > 0.05) / 44100, first: Math.abs(s[0]!), step };
  });
  expect(r.size).toBeLessThan(80_000);
  expect(r.seconds).toBe(4.2);
  expect(r.peak).toBeGreaterThan(0.5); expect(r.peak).toBeLessThan(0.9);
  expect(r.firstLoud).toBeLessThan(0.002);
  expect(r.first).toBe(0); expect(r.step).toBeLessThan(0.005);
});

test('the caller hears a tone until hanging up (MSG-004)', async ({ page }) => {
  await spySound(page);
  await signIn(page, ON);
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  await page.getByRole('region', { name: /^Chat with Theo/ }).getByRole('button', { name: /^Call Theo/ }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect.poll(() => playing(page)).toBe(1);
  await call.getByRole('button', { name: 'Hang up' }).click();
  await expect.poll(() => playing(page)).toBe(0);
});

test('two tabs: only one rings, and answering in one quiets the other (MSG-004)', async ({ page, context }) => {
  test.setTimeout(60_000);
  const other = await context.newPage();
  for (const p of [page, other]) { await spySound(p); await signIn(p, ON, 'voice'); await p.mouse.click(5, 5); }
  const card = (p: Page) => p.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  for (const p of [page, other]) await expect(card(p)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  expect((await playing(page)) + (await playing(other))).toBe(1);
  await card(other).getByRole('button', { name: 'Accept' }).click();
  await expect(card(page)).toHaveCount(0, { timeout: 2500 });
  expect((await playing(page)) + (await playing(other))).toBe(0);
});

type Box = { x: number; y: number; width: number; height: number };
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

for (const tall of [false, true]) {
  test(`a live video call: the slate logo and the ${tall ? 'whole upright picture' : 'picture filling the window'}, nothing covered (MSG-004)`, async ({ page }) => {
    const touch = isPhone(page);
    await fakeCallVideo(page, [{ id: 'm-theo', name: 'Theo Marsh', photo: 'person-marcus-reed', tall }], { photo: 'person-nia-thompson', tall: touch });
    await signIn(page, ON, 'video');
    await page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ }).getByRole('button', { name: 'Accept' }).click({ timeout: 15_000 });
    const call = page.getByRole('dialog', { name: /^Call with Theo/ });
    const them = call.locator('video[aria-label^="Theo"]');
    await expect(them).toBeVisible();
    await expect(them).toHaveCSS('object-fit', tall && !touch ? 'contain' : 'cover');
    const logo = call.getByTestId('call-logo');
    await expect(logo).toHaveAttribute('aria-hidden', 'true');
    const own = page.viewportSize()!;
    const sizes = touch ? [{ ...own, name: 'upright' }, { width: 844, height: 390, name: 'sideways' }, { width: 320, height: 568, name: 'small' }]
      : [{ ...own, name: '1280' }, { width: 1024, height: 640, name: '1024' }, { width: 500, height: 800, name: 'narrow' }];
    for (const v of sizes) {
      await page.setViewportSize({ width: v.width, height: v.height });
      await settled(page);
      if (process.env.SHOTS4) await page.screenshot({ path: `${process.env.SHOTS4}-live-${tall ? 'tall-' : ''}${touch ? 'phone' : 'computer'}-${v.name}.png` });
      const w = (await call.boundingBox())!; const l = (await logo.boundingBox())!;
      if (v.name === '1280') { expect(Math.round(l.width)).toBe(76); expect(Math.round(w.x + w.width - 1 - (l.x + l.width))).toBe(18); expect(Math.round(w.y + w.height - 1 - (l.y + l.height))).toBe(16); }
      if (v.name === 'upright') { expect(Math.round(l.width)).toBe(58); expect(Math.round(l.x - w.x - 1)).toBe(14); expect(Math.round(l.y - w.y - 1)).toBe(12); }
      // A very long name is cut short beside the logo and your own camera.
      await call.locator('p[title]').evaluate((el) => { el.textContent = 'Bartholomew Featherstonehaugh Montgomery the Third'; });
      const parts: Box[] = [l, (await call.locator('p[title]').boundingBox())!, (await call.locator('video[aria-label="Your camera"]').boundingBox())!, (await call.getByText('Calls are never recorded.').boundingBox())!];
      for (const name of [/^Turn camera/, 'Mute', 'Hang up']) parts.push((await call.getByRole('button', { name }).boundingBox())!);
      parts.forEach((a, i) => {
        expect(a.x).toBeGreaterThanOrEqual(w.x - 0.5); expect(a.x + a.width).toBeLessThanOrEqual(w.x + w.width + 0.5); expect(a.y + a.height).toBeLessThanOrEqual(w.y + w.height + 0.5);
        parts.slice(i + 1).forEach((b, j) => expect(i === 0 && j === 2 ? apart(a, { ...b, x: w.x + w.width / 2 - 65, width: 130 }) : apart(a, b), `${v.name}: ${i} and ${i + 1 + j}`).toBe(true));
      });
    }
    // The logo takes no clicks and doesn't get in the way of moving the window.
    expect(await logo.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  });
}
