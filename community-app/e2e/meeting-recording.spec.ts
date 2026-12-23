/**
 * Recording a meeting (REC-001, switch meeting_recording, off) in a real browser, at computer and phone widths, on preview data
 * (made-up people). The meeting's news comes from a stand-in (e2e/fakeCallVideo.ts) and the parts go to this page instead of the
 * data service; the recorder is the real one, and what it made is played back here. It says nothing about real video between
 * people or real storage. With SHOTS6=<dir>/rec1 it saves screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { fakeCallVideo } from './fakeCallVideo';

test.use({ deviceScaleFactor: 2 });
const ON = { live: true, realtime_video: true, meeting_recording: true, messages: true, docked_desktop_chat: true, messenger_chat_heads: true, messenger_group_calls: true };
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS6) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS6}-${name}-${test.info().project.name}.png` }); } };
const THEO = { id: 'm-theo', name: 'Theo Marsh', photo: 'person-ethan-brooks' };
const AMARA = { id: 'm-amara', name: 'Amara Blake', photo: 'person-nia-thompson' };
const ME = { photo: 'person-jasmine-allen' };
type Win = Window & { fakeRecording: (news: object) => void; recordedFor?: object; parts: Blob[]; list?: object[] };
const news = (page: Page, over: object) => page.evaluate((n) => (window as unknown as Win).fakeRecording(n), { id: 'r1', status: 'asking', isHost: false, host: 'Theo Marsh', agreed: false, keepDays: 30, ...over });

async function open(page: Page, hostId: string, modules: Record<string, boolean> = ON, more: { door?: object; list?: object[] } = {}) {
  await fakeCallVideo(page, [THEO, AMARA], ME);
  await page.route(/\/src\/features\/live\/MeetingPage\.tsx/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace(/access\?\.provider === ["']cloudflare_realtime["'] && !LIVE_IS_DEMO/, 'true') }); });
  await page.route(/\/src\/core\/live\/recordings\.ts/, (route) => route.fulfill({ contentType: 'text/javascript', body: `
    const ok = async () => ({ ok: true, value: { id: 'r1', kept: true } }); window.parts = [];
    export const askToRecord = ok, startRecording = ok, stopRecording = ok, finishRecording = ok, deleteRecording = ok;
    export const answerRecording = async (_, agree) => { if (agree && window.recordedFor) window.recordedFor.agreed = true; return { ok: true, value: {} }; };
    export const sendPart = async (_, n, part) => { window.parts[n - 1] = part; return { ok: true }; };
    export const myRecordings = async () => window.list ?? [], allRecordings = async () => (window.list ?? []).map(({ path, mine, ...r }) => r), recordingLink = async () => null;` }));
  await page.addInitScript(([mods, host, m]) => {
    Object.assign(window, { recordedFor: m.door, list: m.list });
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: m.list && host === 'admin' ? 'admin' : 'member', joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    const at = new Date().toISOString();
    localStorage.setItem('ifc-demo-live-v2', JSON.stringify({ settings: { meetingsOn: true, meetingProvider: 'cloudflare_realtime' }, meetings: [{ id: 'meet-e2e', spaceId: '', hostId: host, title: 'Schedule read-through', description: '', startsAt: at, status: 'live', startedAt: at, endedAt: null, privateFor: ['m-maya', 'm-theo'] }] }));
  }, [modules, hostId, more] as const);
  await page.goto('/meetings/meet-e2e');
  return page.getByRole('region', { name: 'Meeting video' });
}

test('asked, agreed, and out again: the question gives both answers the same weight; the REC sign is there while it runs', async ({ page }) => {
  const room = await open(page, 'm-theo');
  await room.getByRole('button', { name: 'Join meeting' }).click();
  await expect(room.getByRole('button', { name: 'Leave' })).toBeVisible();
  await expect(room.getByRole('button', { name: 'Record meeting' })).toHaveCount(0);
  await news(page, {});
  const question = room.getByRole('alertdialog', { name: 'Theo Marsh would like to record this meeting' });
  await expect(question).toBeVisible();
  const [yes, no] = await Promise.all(['I agree', 'I don’t agree'].map((name) => question.getByRole('button', { name, exact: true }).evaluate((b) => { const c = getComputedStyle(b); return [c.backgroundColor, c.color, c.fontSize, b.getBoundingClientRect().height]; })));
  expect(yes).toEqual(no);
  await shot(page, 'asked');
  await news(page, { agreed: true });
  await expect(room.getByText('You agreed. Nothing is recorded until everyone here has agreed.')).toBeVisible();
  await news(page, { status: 'recording', agreed: true });
  await expect(room.getByTestId('rec-sign')).toBeInViewport();
  await shot(page, 'recording');
  await page.evaluate(() => window.scrollTo(0, 400));
  if (isPhone(page)) { await room.getByRole('button', { name: 'Leave' }).scrollIntoViewIfNeeded(); await expect(room.getByTestId('rec-sign')).toBeInViewport(); await shot(page, 'recording-scrolled'); }
  await news(page, { status: 'over', reason: 'withdrew', wasOn: true });
  await expect(room.getByTestId('rec-sign')).toHaveCount(0);
  await expect(room.getByText('Someone changed their mind, so the recording stopped.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the host records: what the browser made plays back, with everyone in it', async ({ page }) => {
  test.setTimeout(90_000);
  const room = await open(page, 'm-maya');
  await room.getByRole('button', { name: 'Join meeting' }).click();
  await room.getByRole('button', { name: 'Record meeting' }).click();
  await news(page, { isHost: true, agreed: true, waitingFor: ['Theo Marsh', 'Amara Blake'], people: ['m-maya'] });
  await expect(room.getByText('Still waiting for: Theo Marsh, Amara Blake')).toBeVisible();
  await shot(page, 'host-waiting');
  await news(page, { isHost: true, agreed: true, waitingFor: [], people: ['m-maya', 'm-theo', 'm-amara'] });
  await news(page, { status: 'recording', isHost: true, agreed: true, people: ['m-maya', 'm-theo', 'm-amara'], everyoneTold: true });
  await expect(room.getByTestId('rec-sign')).toBeVisible();
  await page.waitForTimeout(5_000);
  await shot(page, 'host');
  await news(page, { status: 'over', isHost: true, reason: 'stopped', wasOn: true, overForMs: 0 });
  await expect(room.getByText(/The recording is saved on this meeting’s page/)).toBeVisible({ timeout: 15_000 });
  const made = await page.evaluate(async () => {
    const parts = (window as unknown as Win).parts;
    const type = (await parts[0]!.slice(4, 8).text()) === 'ftyp' ? 'video/mp4' : 'video/webm';
    const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob(parts, { type }));
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error(v.error?.message)); });
    await v.play(); await new Promise((r) => setTimeout(r, 1500));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d')!; g.drawImage(v, 0, 0);
    // How varied each person's place is: a photo is, an empty dark box isn't.
    const varied = [[320, 180], [960, 180]].map(([x, y]) => { const d = g.getImageData(x! - 60, y! - 60, 120, 120).data; const s = new Set<number>(); for (let i = 0; i < d.length; i += 40) s.add(d[i]! >> 4); return s.size; });
    return { type, width: v.videoWidth, height: v.videoHeight, played: v.currentTime, varied, size: parts.reduce((n, p) => n + p.size, 0), picture: c.toDataURL('image/png') };
  });
  expect([made.width, made.height]).toEqual([1280, 720]);
  expect(made.played).toBeGreaterThan(1);
  expect(Math.min(...made.varied)).toBeGreaterThan(3);
  console.log(`recorded as ${made.type}, ${made.size} bytes`);
  if (process.env.SHOTS6) (await import('node:fs')).writeFileSync(`${process.env.SHOTS6}-the-recording-${test.info().project.name}.png`, Buffer.from(made.picture.split(',')[1]!, 'base64'));
});

test('arriving while it is recorded: agree first', async ({ page }) => {
  const room = await open(page, 'm-theo', ON, { door: { id: 'r1', host: 'Theo Marsh', keepDays: 30 } });
  await room.getByRole('button', { name: 'Join meeting' }).click();
  await expect(room.getByText('This meeting is being recorded')).toBeVisible();
  await expect(room.getByRole('button', { name: 'Leave' })).toHaveCount(0);
  await shot(page, 'door');
  await room.getByRole('button', { name: 'Agree and join' }).click();
  await expect(room.getByRole('button', { name: 'Leave' })).toBeVisible();
});

const LIST = [{ id: 'r1', meetingId: 'meet-e2e', spaceId: '', title: 'Schedule read-through', host: 'Maya Chen', startedAt: '2026-12-20T18:00:00Z', endedAt: '2026-12-20T18:47:00Z', bytes: 402_000_000, expiresAt: '2027-01-19T18:47:00Z', path: 'm-maya/r1.mp4', mine: true }];
test('the list: watch, save, delete with a question; the Super Admin only sees that it exists and can delete', async ({ page }) => {
  await open(page, 'm-maya', ON, { list: LIST });
  const list = page.getByRole('region', { name: 'Recordings' });
  await expect(list.getByText(/47 min/)).toBeVisible();
  await expect(list.getByRole('button', { name: 'Watch Schedule read-through' })).toBeVisible();
  await list.scrollIntoViewIfNeeded();
  await shot(page, 'list');
  await list.getByRole('button', { name: 'Delete the recording of Schedule read-through' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete this recording?' })).toBeVisible();
  await shot(page, 'delete');
});
test('the Super Admin’s list', async ({ page }) => {
  await open(page, 'admin', ON, { list: LIST });
  await page.goto('/admin?tab=live');
  const list = page.getByRole('region', { name: 'Recordings' });
  await expect(list.getByRole('button', { name: 'Delete the recording of Schedule read-through' })).toBeVisible();
  await expect(list.getByRole('button', { name: /Watch|Save/ })).toHaveCount(0);
  await list.scrollIntoViewIfNeeded();
  await shot(page, 'admin');
});

test('switch off: nothing about recording in a meeting', async ({ page }) => {
  const room = await open(page, 'm-maya', { ...ON, meeting_recording: false }, { list: LIST });
  await room.getByRole('button', { name: 'Join meeting' }).click();
  await expect(room.getByRole('button', { name: 'Leave' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record meeting' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Recordings' })).toHaveCount(0);
});
