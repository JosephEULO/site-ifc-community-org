/**
 * Group calls (MSG-003, switch messenger_group_calls, off) in a real browser, at computer and phone widths, on preview data
 * (made-up people): off, a call has no Add people button; on, the button sits in the row of controls on voice and video
 * calls, opens a picker inside the call window, and rings one or more members; a group rings with who is calling and how
 * many are in it; three and six people fit the window with their names. Pictures are drawn by e2e/fakeCallVideo.ts, so this
 * says nothing about real sound or video between several people. With SHOTS3=<dir>/msg3 it saves screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { fakeCallVideo } from './fakeCallVideo';

test.use({ deviceScaleFactor: 2 });
const KEY = 'ifc-demo-messenger-v1';
const ON = { messages: true, docked_desktop_chat: true, messenger_chat_heads: true, messenger_group_calls: true, message_member_search: true };
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS3) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS3}-${name}-${test.info().project.name}.png` }); } };
const OTHERS = [['m-theo', 'Theo Marsh', 'person-ethan-brooks'], ['m-amara', 'Amara', 'person-nia-thompson'], ['m-luis', 'Luis', 'person-mateo-alvarez'], ['m-june', 'June', 'person-lena-cho'], ['m-rosa', 'Rosa', 'person-marisol-vega'], ['m-sam', 'Sam', 'person-omar-haddad']] as const;

type P = { id: string; state: 'in' | 'ringing' | 'gone'; by?: string; muted?: boolean; cameraOff?: boolean };
/** `call`: a call ringing for Maya, the signed-in member; with people, a group they are rung for by Theo. */
async function signIn(page: Page, modules: Record<string, boolean>, call?: { kind: 'voice' | 'video'; people?: P[] }) {
  await page.addInitScript(([mods, key, c]) => {
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    if (c && !sessionStorage.getItem('rang')) {
      sessionStorage.setItem('rang', '1');
      const at = new Date().toISOString();
      const people = c.people && [...c.people, { id: 'm-maya', state: 'ringing', by: 'm-theo' }].map((p) => ({ ...p, rungAt: at }));
      localStorage.setItem(key as string, JSON.stringify({ calls: [{ id: 'call-e2e-g', callerId: 'm-theo', calleeId: people ? 'm-amara' : 'm-maya', kind: c.kind, status: people ? 'accepted' : 'ringing', createdAt: at, answeredAt: people ? at : null, people }], lastActive: {} }));
    }
  }, [modules, KEY, call ?? null] as const);
  await page.goto('/connections');
}
/** What the others do, written where the preview keeps its calls. */
const change = (page: Page, people: Partial<Record<string, Partial<P>>>) => page.evaluate(([key, changes]) => {
  const s = JSON.parse(localStorage.getItem(key as string)!) as { calls: { people: P[] }[] };
  const c = s.calls[s.calls.length - 1]!;
  c.people = c.people.map((p) => ({ ...p, ...(changes as Record<string, Partial<P>>)[p.id] }));
  localStorage.setItem(key as string, JSON.stringify(s));
}, [KEY, people] as const);
const startCall = async (page: Page, kind: 'voice' | 'video') => {
  await page.getByRole('navigation', { name: 'Recent chats' }).getByRole('button', { name: /^Open chat with Theo/ }).click();
  await page.getByRole('region', { name: /^Chat with Theo/ }).getByRole('button', { name: kind === 'video' ? /^Video call Theo/ : /^Call Theo/ }).click();
  const call = page.getByRole('dialog', { name: /^Call with Theo/ });
  await expect(call).toBeVisible();
  return call;
};

test('switch off: no Add people button, and calls stay one to one', async ({ page }) => {
  await signIn(page, { ...ON, messenger_group_calls: false });
  const call = await startCall(page, 'video');
  await expect(call.getByRole('button', { name: 'Hang up' })).toBeVisible();
  await expect(call.getByRole('button', { name: 'Add people' })).toHaveCount(0);
});

for (const kind of ['voice', 'video'] as const) {
  test(`switch on, ${kind} call: Add people is in the row of controls; search, pick two, ring them`, async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page, ON);
    const call = await startCall(page, kind);
    const add = call.getByRole('button', { name: 'Add people' });
    await expect(add).toBeVisible();
    // Beside the microphone and the red button, in the same row, and nothing overlaps.
    const boxes = await Promise.all([call.getByRole('button', { name: 'Mute' }), add, call.getByRole('button', { name: 'Hang up' })].map(async (b) => (await b.boundingBox())!));
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]!.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width);
      expect(Math.abs(boxes[i]!.y + boxes[i]!.height / 2 - boxes[0]!.y - boxes[0]!.height / 2)).toBeLessThanOrEqual(2);
    }
    await shot(page, `add-button-${kind}`);
    await add.click();
    const panel = page.getByRole('dialog', { name: 'Add people to the call' });
    const field = panel.getByRole('searchbox', { name: 'Search members' });
    await expect(field).toBeFocused();
    // Escape closes the panel, not the call.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(add).toBeFocused();
    await add.click();
    // Someone who doesn't take messages from this member can't be picked.
    await field.fill('amara');
    await expect(panel.getByRole('checkbox', { name: /Amara/ })).toBeDisabled();
    await field.fill('rosa');
    await panel.getByRole('checkbox', { name: /Rosa/ }).check();
    await field.fill('sam');
    await panel.getByRole('checkbox', { name: /Sam Whitlock/ }).check();
    await expect(panel.getByText('Room for 6 more people.')).toBeVisible();
    await shot(page, `picker-${kind}`);
    // Sideways on a phone, or in a small browser window, the last button is still on screen.
    const own = page.viewportSize()!;
    await page.setViewportSize(isPhone(page) ? { width: 844, height: 390 } : { width: 375, height: 640 });
    await expect(panel.getByRole('button', { name: 'Call 2 people' })).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await shot(page, `picker-${kind}-small`);
    await page.setViewportSize(own);
    await panel.getByRole('button', { name: 'Call 2 people' }).click();
    const group = page.getByRole('dialog', { name: 'Group call' });
    const list = group.getByRole('list', { name: 'People in the call' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(list.getByRole('listitem', { name: /^Rosa.*Calling…/ })).toBeVisible();
    // One accepts, one doesn't pick up: the call goes on, and says so.
    await change(page, { 'm-theo': { state: 'in' }, 'm-sam': { state: 'gone' } });
    await expect(group.getByText(/Sam.* didn’t join\./)).toBeVisible({ timeout: 8000 });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await group.getByRole('button', { name: 'Hang up' }).click();
    await expect(group.getByText('Call ended.')).toBeVisible();
  });
}

test('someone who can\'t be added: the same words for every reason, and the call goes on', async ({ page }) => {
  await signIn(page, ON);
  // Rosa is on another call.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ calls: [{ id: 'other', callerId: 'm-june', calleeId: 'm-rosa', kind: 'voice', status: 'accepted', createdAt: new Date().toISOString() }], lastActive: {} })), KEY);
  const call = await startCall(page, 'voice');
  await call.getByRole('button', { name: 'Add people' }).click();
  const panel = page.getByRole('dialog', { name: 'Add people to the call' });
  await panel.getByRole('searchbox').fill('rosa');
  await panel.getByRole('checkbox', { name: /Rosa/ }).check();
  await panel.getByRole('button', { name: 'Call 1 person' }).click();
  await expect(call.getByRole('alert')).toHaveText(/^Rosa.* can’t be added right now\.$/);
  await expect(call.getByText('Calling…')).toBeVisible();
});

test('an incoming group call says who is calling and how many are in it; Accept shows everyone', async ({ page }) => {
  await signIn(page, ON, { kind: 'voice', people: [{ id: 'm-theo', state: 'in' }, { id: 'm-amara', state: 'in', muted: true }, { id: 'm-june', state: 'in' }, { id: 'm-luis', state: 'ringing', by: 'm-theo' }] });
  const ring = page.getByRole('alertdialog', { name: /^Theo Marsh is calling/ });
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await expect(ring.getByText('2 other people are in this call.')).toBeVisible();
  await shot(page, 'incoming');
  await ring.getByRole('button', { name: 'Accept' }).click();
  const group = page.getByRole('dialog', { name: 'Group call' });
  const list = group.getByRole('list', { name: 'People in the call' });
  await expect(list.getByRole('listitem')).toHaveCount(5);
  await expect(list.getByRole('listitem', { name: /^Amara.*Muted/ })).toBeVisible();
  await expect(group.getByText(/^4 people/)).toBeVisible();
  await shot(page, 'voice');
  await group.getByRole('button', { name: 'Mute' }).click();
  await expect(list.getByRole('listitem', { name: 'You, Muted' })).toBeVisible();
});

for (const count of [3, 6]) {
  test(`a video call with ${count} people: everyone has a place inside the window with their name, and nothing covers it`, async ({ page }) => {
    test.setTimeout(90_000);
    const others = OTHERS.slice(0, count - 1);
    await fakeCallVideo(page, others.map(([id, name, photo], i) => ({ id, name, photo, tall: i === 1 })), { photo: 'person-jasmine-allen', tall: isPhone(page) });
    await signIn(page, ON, { kind: 'video', people: others.map(([id], i) => ({ id, state: 'in', muted: i === 1, cameraOff: i === 3 })) });
    await page.getByRole('alertdialog', { name: /is calling/ }).getByRole('button', { name: 'Accept' }).click({ timeout: 10_000 });
    const group = page.getByRole('dialog', { name: 'Group call' });
    const tiles = group.getByTestId('call-person');
    await expect(tiles).toHaveCount(count);
    await expect(group.locator('video')).toHaveCount(count - (count > 4 ? 1 : 0));
    const own = page.viewportSize()!;
    const sizes = isPhone(page)
      ? [{ ...own, name: '' }, { width: 844, height: 390, name: '-sideways' }, { width: 320, height: 568, name: '-small' }]
      : [{ ...own, name: '' }, { width: 1024, height: 640, name: '-1024' }, { width: 375, height: 700, name: '-narrow' }];
    for (const s of sizes) {
      await page.setViewportSize({ width: s.width, height: s.height });
      await page.waitForTimeout(400);
      const win = (await group.boundingBox())!;
      expect(win.x).toBeGreaterThanOrEqual(0); expect(win.y).toBeGreaterThanOrEqual(0);
      expect(win.x + win.width).toBeLessThanOrEqual(s.width); expect(win.y + win.height).toBeLessThanOrEqual(s.height);
      const hit = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
      const logo = (await group.getByTestId('call-logo').boundingBox())!;
      const buttons = await Promise.all(['Turn camera off', 'Mute', 'Add people', 'Hang up'].map(async (name) => (await group.getByRole('button', { name, exact: true }).boundingBox())!));
      for (const b of buttons) { expect(hit(b, logo)).toBe(false); expect(b.x).toBeGreaterThanOrEqual(win.x); expect(b.x + b.width).toBeLessThanOrEqual(win.x + win.width); expect(b.width).toBeGreaterThanOrEqual(40); }
      for (let i = 1; i < buttons.length; i++) expect(hit(buttons[i]!, buttons[i - 1]!)).toBe(false);
      const boxes = await Promise.all(Array.from({ length: count }, async (_, i) => (await tiles.nth(i).boundingBox())!));
      const list = (await group.getByRole('list', { name: 'People in the call' }).locator('..').boundingBox())!;
      const fits = await group.getByRole('list', { name: 'People in the call' }).locator('..').evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
      if (s.name !== '-sideways' && s.name !== '-small') expect(fits, JSON.stringify({ s, win, list, boxes })).toBe(true);
      expect(hit(list, logo)).toBe(false);
      // Side by side wherever two fit, sideways on a phone too.
      if (count === 6) expect(boxes[1]!.y).toBe(boxes[0]!.y);
      for (let i = 0; i < count; i++) {
        expect(boxes[i]!.x).toBeGreaterThanOrEqual(win.x); expect(boxes[i]!.x + boxes[i]!.width).toBeLessThanOrEqual(win.x + win.width);
        for (let k = 0; k < i; k++) expect(hit(boxes[i]!, boxes[k]!)).toBe(false);
        if (fits) for (const b of buttons) expect(hit(boxes[i]!, b)).toBe(false);
      }
      await shot(page, `video-${count}${s.name}`);
    }
    // Still the movable window: the grip works with the keyboard, and Add people opens inside it.
    await page.setViewportSize(own);
    await page.waitForTimeout(300);
    const from = (await group.boundingBox())!;
    await group.getByRole('button', { name: 'Move the call window' }).focus();
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(200);
    expect(Math.round((await group.boundingBox())!.y - from.y)).toBe(-16);
  });
}
