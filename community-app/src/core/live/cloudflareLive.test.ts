/**
 * Piece 8 of the move to Cloudflare (App-Switch-Map.md): Live sessions, their chat, Meetings, and the moved live-pass,
 * realtime-room and stream-video functions, against a stand-in data service. They send what the data service needs and
 * shape its answers the same way supabaseLive.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareLive';
import { setSessionToken } from '../api/cloudflareClient';
import { createCloudflareStreamAdapter } from '../media/stream';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const hostCard = { id: 'p2', handle: 'halhost', display_name: 'Hal Host', avatar: null, is_ai: false, ai_tag: false };
const sessionRow = {
  id: 's1', event_id: null, kind: 'embed', provider: 'youtube', title: 'Table read', description: 'Act one', status: 'live', started_at: '2026-11-20T11:00:00.000Z',
  ended_at: null, resource_id: null, space: { id: 'sp1', name: 'Crew Room', slug: 'crew' }, host: hostCard,
  links: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', replay_url: null },
};

describe('Live sessions', () => {
  it('lists, opens and checks access, mapping rows as supabaseLive.ts does', async () => {
    expect(await cf.liveNow(visitor)).toEqual([]);
    expect(calls).toHaveLength(0);
    script['GET /live/now'] = { body: [sessionRow, { ...sessionRow, id: 's2', space: null, host: { ...hostCard, is_ai: true, ai_tag: false }, links: null }] };
    const [a, b] = await cf.liveNow(me);
    expect(a).toMatchObject({ id: 's1', kind: 'embed', provider: 'youtube', startedAt: '2026-11-20T11:00:00.000Z', eventId: null, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', replayUrl: null,
      space: { slug: 'crew' }, host: { handle: 'halhost', displayName: 'Hal Host' } });
    expect(a!.host!.isAi).toBeUndefined();
    expect(b).toMatchObject({ url: null, space: { id: '', name: 'A Room', slug: '' }, host: { isAi: true, aiTagOff: true } });
    script['GET /live/spaces/sp1/sessions'] = { body: [sessionRow] };
    expect((await cf.spaceSessions(me, 'sp1')).map((s) => s.id)).toEqual(['s1']);
    script['GET /live/sessions/s1'] = { body: sessionRow };
    expect((await cf.getSession(me, 's1'))!.title).toBe('Table read');
    script['GET /live/sessions/nope'] = { body: null };
    expect(await cf.getSession(me, 'nope')).toBeNull();
    script['GET /live/access'] = { body: { watch: true, goLive: true, goLiveCamera: false, cameraConnected: false, cameraProvider: 'agora', cameraMinutesLeft: 9000 } };
    expect(await cf.liveAccess(me, 'sp1')).toEqual({ watch: true, goLive: true, goLiveCamera: false, cameraConnected: false, cameraAtCap: false, cameraProvider: 'agora', cameraMinutesLeft: 9000 });
    expect(calls.at(-1)!.url).toBe('/live/access?space=sp1');
    script['GET /live/access'] = { status: 500, body: { error: 'server_error' } };
    expect((await cf.liveAccess(me)).watch).toBe(false);
  });

  it('goes live and ends, checking the form first and passing refusals through', async () => {
    expect(await cf.startSession(me, { spaceId: 'sp1', kind: 'link', link: 'x', title: 'ab', description: '' })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    script['POST /live/sessions/s1/end'] = refusal('Only the host or a moderator can end this session.');
    script['POST /live/sessions'] = refusal('Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.');
    expect((await cf.startSession(me, { spaceId: 'sp1', kind: 'link', link: 'https://example.org', title: 'Table read', description: '' })).ok).toBe(false);
    expect(calls.at(-1)!.body).toEqual({ space: 'sp1', kind: 'link', link: 'https://example.org', title: 'Table read', description: '' });
    script['POST /live/sessions'] = { body: 's9' };
    expect(await cf.startSession(me, { spaceId: 'sp1', kind: 'camera', link: '', title: 'Camera read', description: '' })).toEqual({ ok: true, value: 's9' });
    expect(await cf.endSession(me, 's1')).toEqual({ ok: false, errors: ['Only the host or a moderator can end this session.'] });
    expect(calls.at(-1)!.body).toEqual({ replay_link: null });
    script['POST /live/sessions/s1/end'] = { body: 'r1' };
    expect(await cf.endSession(me, 's1', 'https://youtu.be/dQw4w9WgXcQ')).toEqual({ ok: true, value: 'r1' });
    script['POST /live/sessions/s1/end'] = { body: null };
    expect(await cf.endSession(me, 's1')).toEqual({ ok: true, value: null });
  });

  it('reads, posts and moderates the chat', async () => {
    script['GET /live/sessions/s1/messages'] = { body: [{ id: 'm1', kind: 'question', body: 'When?', created_at: '2026-11-20T11:01:00.000Z', answered_at: '2026-11-20T11:02:00.000Z', hidden_at: null, author: hostCard }] };
    expect(await cf.listLiveMessages(me, 's1')).toEqual([{ id: 'm1', author: expect.objectContaining({ handle: 'halhost' }), kind: 'question', body: 'When?', createdAt: '2026-11-20T11:01:00.000Z', answered: true, hidden: false }]);
    script['POST /live/sessions/s1/messages'] = refusal('Slow down a little: 10 messages a minute at most.');
    expect(await cf.postLiveMessage(me, 's1', 'chat', 'hi')).toEqual({ ok: false, errors: ['Slow down a little: 10 messages a minute at most.'] });
    expect(calls.at(-1)!.body).toEqual({ kind: 'chat', body: 'hi' });
    script['POST /live/messages/m1/moderate'] = { body: true };
    expect(await cf.moderateLiveMessage(me, 'm1', 'hide')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ action: 'hide' });
  });

  it('shows usage and saves settings in one call; the replay id only when it looks like one', async () => {
    const usage = { settings: { camera_hosts: 'moderators', camera_provider: 'zoom', camera_on: true, monthly_minute_ceiling: 500, warn_at_percent: 80, replay_retention_days: null,
      meetings_on: true, meeting_participant_cap: 12, meeting_provider: 'cloudflare_realtime', realtime_monthly_gb_cap: 800, realtime_warn_percent: 80 },
      minutesThisMonth: 400, nearLimit: true, atLimit: false, realtimeGbThisMonth: 1.5, realtimeOn: true, realtimeNearCap: false, realtimeAtCap: false };
    script['GET /live/usage'] = refusal('Only the Super Admin sees Live settings.');
    expect(await cf.liveUsage(me)).toBeNull();
    script['GET /live/usage'] = { body: usage };
    expect(await cf.liveUsage(me)).toMatchObject({ minutesThisMonth: 400, nearLimit: true, realtimeGbThisMonth: 1.5,
      settings: { cameraHosts: 'moderators', cameraProvider: 'zoom', cameraOn: true, replayRetentionDays: null, meetingParticipantCap: 12, meetingProvider: 'cloudflare_realtime' } });
    script['POST /live/settings'] = { body: usage };
    calls = [];
    expect((await cf.saveLiveSettings(me, { cameraOn: true }))).toMatchObject({ ok: true, value: { settings: { cameraOn: true } } });
    expect(calls).toEqual([{ url: '/live/settings', method: 'POST', body: { settings: { cameraOn: true } } }]);
    script['POST /live/settings'] = refusal('Only the Super Admin changes Live settings.');
    expect(await cf.saveLiveSettings(me, {})).toEqual({ ok: false, errors: ['Only the Super Admin changes Live settings.'] });
    script['GET /live/sessions/s1/replay'] = { body: 'c'.repeat(32) };
    expect(await cf.liveReplay(me, 's1')).toBe('c'.repeat(32));
    script['GET /live/sessions/s1/replay'] = { body: 'not-a-uid' };
    expect(await cf.liveReplay(me, 's1')).toBeNull();
  });

  it('keeps LIVE badges current: live_status, the poll and the heartbeat', async () => {
    script['GET /live/status'] = { body: [{ id: 's1', spaceId: 'sp1', hostId: 'p2', title: 'Table read', startedAt: '2026-11-20T11:00:00.000Z' }] };
    expect(await cf.liveStatus(me)).toEqual([{ id: 's1', spaceId: 'sp1', hostId: 'p2', eventId: null, title: 'Table read', startedAt: '2026-11-20T11:00:00.000Z' }]);
    script['GET /live/status'] = refusal('The resource library is switched off right now.');
    await expect(cf.liveStatus(me)).rejects.toThrow('The resource library is switched off right now.');
    vi.useFakeTimers();
    const seen: string[] = [];
    const stop = cf.onLiveChange((c) => seen.push(c.kind));
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(['changed']);
    vi.advanceTimersByTime(cf.LIVE_POLL_MS);
    expect(seen).toEqual(['changed', 'changed']);
    stop();
    vi.advanceTimersByTime(cf.LIVE_POLL_MS * 3);
    expect(seen).toHaveLength(2);
    vi.useRealTimers();
    script['POST /live/sessions/s1/heartbeat'] = { body: true };
    expect(await cf.liveHeartbeat(me, 's1')).toBe(true);
    script['POST /live/sessions/s1/heartbeat'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.liveHeartbeat(me, 's1')).toBe(false);
    cf.resetDemoLive();
  });
});

describe('Meetings', () => {
  const meetingRow = { id: 'mt1', title: 'Notes session', description: '', starts_at: '2026-11-20T11:00:00.000Z', status: 'live', started_at: '2026-11-20T11:00:00.000Z', ended_at: null,
    space: { id: 'sp1', name: 'Crew Room', slug: 'crew' }, host: hostCard };

  it('lists with who is in the call, opens one, and checks access', async () => {
    expect(await cf.spaceMeetings(visitor, 'sp1')).toEqual([]);
    script['GET /meetings/spaces/sp1'] = { body: [meetingRow, { ...meetingRow, id: 'mt2', status: 'scheduled', started_at: null }] };
    script['GET /meetings/counts/sp1'] = { body: { mt1: 3 } };
    const list = await cf.spaceMeetings(me, 'sp1');
    expect(list.map((m) => [m.id, m.status, m.inCall])).toEqual([['mt1', 'live', 3], ['mt2', 'scheduled', 0]]);
    expect(list[0]).toMatchObject({ startsAt: '2026-11-20T11:00:00.000Z', host: { handle: 'halhost' }, space: { slug: 'crew' } });
    script['GET /meetings/mt1'] = { body: meetingRow };
    expect((await cf.getMeeting(me, 'mt1'))!.inCall).toBe(3);
    script['GET /meetings/access'] = { body: { meetingsOn: true, canHost: true, participantCap: 12, canJoinTier: true, provider: 'cloudflare_realtime' } };
    expect(await cf.meetingAccess(me, 'sp1')).toEqual({ meetingsOn: true, canHost: true, participantCap: 12, canJoinTier: true, provider: 'cloudflare_realtime' });
  });

  it('schedules, starts, ends and leaves; private calls stay off', async () => {
    script['POST /meetings'] = refusal('Meetings aren\'t switched on.');
    expect(await cf.scheduleMeeting(me, { spaceId: 'sp1', title: 'Notes session', description: '', startsAt: null })).toEqual({ ok: false, errors: ['Meetings aren\'t switched on.'] });
    expect(calls.at(-1)!.body).toEqual({ space: 'sp1', title: 'Notes session', description: '', starts_at: null });
    script['POST /meetings/mt1/start'] = { body: true };
    script['POST /meetings/mt1/end'] = refusal('Only the host or a moderator can end this meeting.');
    script['POST /meetings/mt1/leave'] = { body: true };
    expect(await cf.startMeeting(me, 'mt1')).toEqual({ ok: true, value: true });
    expect(await cf.endMeeting(me, 'mt1')).toEqual({ ok: false, errors: ['Only the host or a moderator can end this meeting.'] });
    expect(await cf.leaveMeeting(me, 'mt1')).toEqual({ ok: true, value: true });
    expect(await cf.callAccess(me)).toEqual({ on: false, canCall: false });
    expect((await cf.startPrivateCall(me, 'p2', 'video')).ok).toBe(false);
    expect((await cf.joinMeetingDemo(me, 'mt1')).ok).toBe(false);
  });
});

describe('the moved functions', () => {
  it('the camera adapter gets passes from /live/pass, with the function’s own refusals', async () => {
    const adapter = cf.cloudflareCameraAdapter();
    script['POST /live/pass'] = { status: 503, body: { error: 'Not connected yet: Cloudflare Stream Live (camera Live).', connected: false, provider: 'cloudflare_stream' } };
    expect(await adapter.join('s1')).toEqual({ ok: false, error: 'Not connected yet: Cloudflare Stream Live (camera Live).' });
    expect(calls.at(-1)).toEqual({ url: '/live/pass', method: 'POST', body: { action: 'pass', sessionId: 's1' } });
    script['POST /live/pass'] = { body: { role: 'viewer', provider: 'cloudflare_stream', credentials: { kind: 'whep', whepUrl: 'https://customer-abc123.cloudflarestream.com/tok/webRTC/play' }, expiresAt: 'x' } };
    expect(await adapter.join('s1')).toEqual({ ok: true, role: 'viewer', credentials: { kind: 'whep', whepUrl: 'https://customer-abc123.cloudflarestream.com/tok/webRTC/play' } });
    script['POST /live/pass'] = { body: { role: 'participant', provider: 'zoom', credentials: { kind: 'zoom-video', topic: 'ifc-meeting-11111111-1111-4111-8111-111111111111', signature: 'sig', role: 'participant' } } };
    expect(await adapter.meetingJoin('11111111-1111-4111-8111-111111111111')).toMatchObject({ ok: true, role: 'participant' });
    script['POST /live/pass'] = { body: { uploadUrl: 'https://upload.videodelivery.net/one' } };
    expect(await adapter.replayUpload('s1')).toEqual({ ok: true, uploadUrl: 'https://upload.videodelivery.net/one' });
  });

  it('the Realtime room call keeps the status and every field', async () => {
    script['POST /meetings/realtime'] = { status: 403, body: { error: 'This meeting is full (10 people at most).', ended: true } };
    expect(await cf.cloudflareRealtimeCall({ meetingId: 'mt1', action: 'join' })).toEqual({ status: 403, body: { error: 'This meeting is full (10 people at most).', ended: true } });
    expect(calls.at(-1)!.body).toEqual({ meetingId: 'mt1', action: 'join' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect((await cf.cloudflareRealtimeCall({ meetingId: 'mt1', action: 'heartbeat' })).status).toBe(0);
  });

  it('stands in for supabase().functions, so the Stream adapter works on the data service', async () => {
    script['POST /stream/video'] = { status: 503, body: { error: 'Not connected yet: Cloudflare Stream', connected: false } };
    const stream = createCloudflareStreamAdapter(cf.dataServiceFunctions);
    await expect(stream.playback('c'.repeat(32))).rejects.toThrow('Not connected yet: Cloudflare Stream');
    script['POST /stream/video'] = { body: { uid: 'c'.repeat(32), expiresAt: 1, iframe: 'i', hls: 'h', thumbnail: 't' } };
    expect((await stream.playback('c'.repeat(32))).hls).toBe('h');
    expect(calls.at(-1)).toEqual({ url: '/stream/video', method: 'POST', body: { action: 'playback', uid: 'c'.repeat(32) } });
    expect((await cf.dataServiceFunctions.functions.invoke('send-push', { body: {} })).error!.message).toMatch(/hasn’t moved/);
  });
});
