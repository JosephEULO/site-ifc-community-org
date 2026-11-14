/**
 * Zoom for Live and Meetings, with no Zoom account: settings from the environment, Video SDK tokens and Meeting SDK
 * signatures checked with Node's own HMAC, and the passes the live-pass function hands out. Nothing here talks to Zoom.
 */
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { meetingPass, PassError, readLiveProvider, zoomMeetingPass, type CameraStore } from './livePass';
import { parseZoomJoinUrl, readZoomMeetingConfig, readZoomVideoConfig, zoomTopic } from './zoom';
import { missingForCheck, zoomCheck } from './integrations';

const SESSION = '11111111-2222-4333-8444-555555555555';
const VIDEO = { ZOOM_VIDEO_SDK_KEY: 'VideoKeyAbCdEf123456', ZOOM_VIDEO_SDK_SECRET: 'VideoSecret'.padEnd(36, 'x') };
const MEETING = { ZOOM_MEETING_SDK_KEY: 'MeetingClientId12345', ZOOM_MEETING_SDK_SECRET: 'MeetingSecret'.padEnd(32, 'y') };
const env = (vars: Record<string, string>) => (name: string) => vars[name];
const NOW = new Date('2026-11-14T12:00:00Z');
const IAT = Math.floor(NOW.getTime() / 1000);
const store: CameraStore = { async get() { return null; }, async save() { throw new Error('Zoom saves nothing'); } };

/** Checks an HS256 JWT with Node's crypto and returns its payload. */
function verify(jwt: string, secret: string): Record<string, unknown> {
  const [head = '', body = '', sig = ''] = jwt.split('.');
  expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
  expect(createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')).toBe(sig);
  return JSON.parse(Buffer.from(body, 'base64url').toString());
}

describe('Zoom settings', () => {
  it('are not connected until a key and secret pair is set and well formed', () => {
    expect(readZoomVideoConfig(env({}))).toBeNull();
    expect(readZoomVideoConfig(env({ ...VIDEO, ZOOM_VIDEO_SDK_SECRET: 'short' }))).toBeNull();
    expect(readZoomVideoConfig(env(VIDEO))).toEqual({ key: VIDEO.ZOOM_VIDEO_SDK_KEY, secret: VIDEO.ZOOM_VIDEO_SDK_SECRET });
    expect(readZoomMeetingConfig(env(VIDEO))).toBeNull();
    expect(readLiveProvider('zoom', env({}))).toBeNull();
  });

  it('Check connection is the values’ shape only (Zoom has no harmless read for SDK credentials)', () => {
    expect(missingForCheck('zoom', env({}))?.ok).toBe(false);
    expect(zoomCheck(env(VIDEO))).toMatchObject({ ok: true, message: expect.stringMatching(/Video SDK pair/) });
    expect(zoomCheck(env({ ...VIDEO, ...MEETING })).message).toMatch(/Video SDK pair .* and the Meeting SDK pair/);
  });
});

describe('Video SDK passes (camera Live)', () => {
  it('the host gets role_type 1 and viewers role_type 0, for this session only, lasting Zoom’s minimum 30 minutes', async () => {
    const zoom = readLiveProvider('zoom', env(VIDEO))!;
    const calls: unknown[] = [];
    const fetchSpy = (async (...a: unknown[]) => { calls.push(a); return new Response('{}'); }) as unknown as typeof fetch;
    const host = await zoom.issuePass({ sessionId: SESSION, title: 'x', role: 'host', ttlSeconds: 600, store, fetch: fetchSpy, now: NOW });
    const viewer = await zoom.issuePass({ sessionId: SESSION, title: 'x', role: 'viewer', ttlSeconds: 600, store, fetch: fetchSpy, now: NOW });
    expect(calls).toEqual([]);
    for (const [pass, role] of [[host, 1], [viewer, 0]] as const) {
      expect(pass.credentials).toMatchObject({ kind: 'zoom-video', topic: `ifc-live-${SESSION}` });
      const c = pass.credentials as { signature: string };
      expect(verify(c.signature, VIDEO.ZOOM_VIDEO_SDK_SECRET)).toEqual({ app_key: VIDEO.ZOOM_VIDEO_SDK_KEY, role_type: role, tpc: `ifc-live-${SESSION}`, version: 1, iat: IAT, exp: IAT + 1800 });
      expect(pass.expiresAt).toBe('2026-11-14T12:30:00.000Z');
    }
    expect(() => zoomTopic('live', 'not-a-session')).toThrow();
  });
});

describe('Meetings', () => {
  it('the meeting’s host is host, everyone else a participant, in that meeting’s own session', async () => {
    const host = await meetingPass(env(VIDEO), SESSION, 'host', NOW);
    const guest = await meetingPass(env(VIDEO), SESSION, 'participant', NOW);
    expect(verify((host!.credentials as { signature: string }).signature, VIDEO.ZOOM_VIDEO_SDK_SECRET)).toMatchObject({ role_type: 1, tpc: `ifc-meeting-${SESSION}` });
    expect(verify((guest!.credentials as { signature: string }).signature, VIDEO.ZOOM_VIDEO_SDK_SECRET)).toMatchObject({ role_type: 0, tpc: `ifc-meeting-${SESSION}` });
    expect(await meetingPass(env({}), SESSION, 'host', NOW)).toBeNull();
  });
});

describe('Zoom meeting links in the page (Meeting SDK)', () => {
  it('reads the meeting number and passcode from the stored link, and nothing else', () => {
    expect(parseZoomJoinUrl('https://us02web.zoom.us/j/81234567890?pwd=abc123')).toEqual({ meetingNumber: '81234567890', password: 'abc123' });
    expect(parseZoomJoinUrl('https://zoom.us/j/812345678')).toEqual({ meetingNumber: '812345678', password: '' });
    expect(parseZoomJoinUrl('https://evil.example/zoom.us/j/81234567890')).toBeNull();
  });

  it('signs attendees only (role 0), never host', async () => {
    const pass = await zoomMeetingPass(env(MEETING), 'https://us02web.zoom.us/j/81234567890?pwd=abc123', NOW);
    const c = pass!.credentials as { kind: string; sdkKey: string; signature: string; meetingNumber: string; password: string };
    expect(c).toMatchObject({ kind: 'zoom-meeting', sdkKey: MEETING.ZOOM_MEETING_SDK_KEY, meetingNumber: '81234567890', password: 'abc123' });
    expect(verify(c.signature, MEETING.ZOOM_MEETING_SDK_SECRET)).toEqual({ appKey: MEETING.ZOOM_MEETING_SDK_KEY, sdkKey: MEETING.ZOOM_MEETING_SDK_KEY, mn: '81234567890', role: 0, iat: IAT, exp: IAT + 1800, tokenExp: IAT + 1800 });
    expect(await zoomMeetingPass(env({}), 'https://zoom.us/j/812345678', NOW)).toBeNull();
    await expect(zoomMeetingPass(env(MEETING), 'https://meet.google.com/abc-defg-hij', NOW)).rejects.toBeInstanceOf(PassError);
  });
});
