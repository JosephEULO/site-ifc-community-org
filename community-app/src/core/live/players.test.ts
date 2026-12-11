/**
 * The in-page players and the Zoom passes, with fakes only: nothing here loads an SDK, opens a camera, or reaches Agora
 * or Zoom. The fakes follow the SDKs' type files.
 */
import { describe, expect, it, vi } from 'vitest';
import { MEETINGS_NOT_CONNECTED, passCameraAdapter } from './camera';
import { agoraBroadcast, agoraWatch, hlsPlay, zoomJoin, zoomMeetingEmbed, type AgoraRemoteUser, type AgoraSdk, type HlsSdk, type ZoomUser, type ZoomVideoSdk } from './players';
import { loadZoomMeeting } from './sdkLoaders';

const SESSION = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ZOOM_PASS = { kind: 'zoom-video' as const, topic: `ifc-meeting-${SESSION}`, signature: 'h.p.s', role: 'participant' as const };

describe('Zoom passes from the live-pass function', () => {
  it('accepts a Zoom Video SDK pass for camera Live and Meetings, and a Zoom meeting attendee pass; refuses odd ones', async () => {
    const answers = [
      { status: 200, body: { role: 'viewer', credentials: { kind: 'zoom-video', topic: `ifc-live-${SESSION}`, signature: 'h.p.s', role: 'viewer' } } },
      { status: 200, body: { role: 'viewer', credentials: { kind: 'zoom-meeting', sdkKey: 'k', signature: 's', meetingNumber: '12345678901', password: 'pw' } } },
      { status: 200, body: { role: 'viewer', credentials: { kind: 'zoom-video', topic: 'someone-elses-session', signature: 's', role: 'viewer' } } },
      { status: 200, body: { role: 'participant', provider: 'zoom', credentials: ZOOM_PASS } },
      { status: 503, body: { error: 'Not connected yet: Zoom (Video SDK).', connected: false } },
      { status: 403, body: { error: 'This meeting is full (10 people at most).' } },
      { status: 500, body: {} },
    ];
    const sent: Record<string, string>[] = [];
    const adapter = passCameraAdapter(async (body) => { sent.push(body); return answers.shift()!; });
    expect(await adapter.join(SESSION)).toMatchObject({ ok: true, role: 'viewer', credentials: { kind: 'zoom-video' } });
    expect(await adapter.join(SESSION)).toMatchObject({ ok: true, credentials: { kind: 'zoom-meeting', meetingNumber: '12345678901' } });
    expect((await adapter.join(SESSION)).ok).toBe(false);
    expect(await adapter.meetingJoin(SESSION)).toEqual({ ok: true, role: 'participant', credentials: ZOOM_PASS });
    expect(await adapter.meetingJoin(SESSION)).toEqual({ ok: false, error: 'Not connected yet: Zoom (Video SDK).' });
    expect(await adapter.meetingJoin(SESSION)).toEqual({ ok: false, error: 'This meeting is full (10 people at most).' });
    expect(await adapter.meetingJoin(SESSION)).toEqual({ ok: false, error: MEETINGS_NOT_CONNECTED });
    expect(sent[3]).toEqual({ action: 'meeting-pass', meetingId: SESSION });
  });
});

function fakeAgora() {
  const handlers: Record<string, (u: AgoraRemoteUser, t: 'video' | 'audio') => void> = {};
  const calls: string[] = [];
  const client = {
    setClientRole: vi.fn(async (role: string) => { calls.push(`role:${role}`); }),
    join: vi.fn(async (appId: string, channel: string, _t: string, uid: number) => { calls.push(`join:${appId}:${channel}:${uid}`); }),
    publish: vi.fn(async (tracks: unknown[]) => { calls.push(`publish:${tracks.length}`); }),
    subscribe: vi.fn(async (_u: AgoraRemoteUser, t: string) => { calls.push(`subscribe:${t}`); }),
    on: vi.fn((e: string, fn: (u: AgoraRemoteUser, t: 'video' | 'audio') => void) => { handlers[e] = fn; }),
    leave: vi.fn(async () => { calls.push('leave'); }),
  };
  const track = () => ({ close: vi.fn() });
  const sdk: AgoraSdk = { createClient: () => client, createCustomVideoTrack: vi.fn(async () => track()), createCustomAudioTrack: vi.fn(async () => track()) };
  return { sdk, client, handlers, calls };
}

describe('Agora in the page', () => {
  const pass = { kind: 'agora' as const, appId: 'app', channel: 'ifc-1', uid: '42', token: '007t', clientRole: 'audience' as const };
  it('watches as audience and plays the host’s picture and sound', async () => {
    const { sdk, handlers, calls } = fakeAgora();
    const el = document.createElement('div');
    const playing = vi.fn();
    const run = await agoraWatch(pass, el, sdk, playing);
    expect(calls).toEqual(['role:audience', 'join:app:ifc-1:42']);
    const user = { uid: 7, videoTrack: { play: vi.fn(), stop: vi.fn() }, audioTrack: { play: vi.fn(), stop: vi.fn() } };
    handlers['user-published']!(user, 'video');
    handlers['user-published']!(user, 'audio');
    await vi.waitFor(() => expect(user.audioTrack.play).toHaveBeenCalled());
    expect(user.videoTrack.play).toHaveBeenCalledWith(el);
    expect(playing).toHaveBeenCalledWith(true);
    await run.stop();
    expect(calls.at(-1)).toBe('leave');
  });

  it('broadcasts the host’s own camera, and only as host', async () => {
    const { sdk, calls } = fakeAgora();
    const camera = { getVideoTracks: () => [{ kind: 'video' }], getAudioTracks: () => [{ kind: 'audio' }] } as unknown as MediaStream;
    await expect(agoraBroadcast(pass, camera, sdk)).rejects.toThrow('Only the host can broadcast.');
    const run = await agoraBroadcast({ ...pass, clientRole: 'host' }, camera, sdk);
    expect(calls).toEqual(['role:host', 'join:app:ifc-1:42', 'publish:2']);
    await run.stop();
  });
});

function fakeZoom(others: ZoomUser[] = []) {
  const handlers: Record<string, (p: never) => void> = {};
  const me: ZoomUser = { userId: 1, displayName: 'Me', bVideoOn: false };
  const users = [me, ...others];
  const calls: string[] = [];
  const stream = {
    startVideo: vi.fn(async () => { calls.push('startVideo'); }),
    stopVideo: vi.fn(async () => { calls.push('stopVideo'); }),
    startAudio: vi.fn(async (o?: { speakerOnly?: boolean }) => { calls.push(o?.speakerOnly ? 'listen' : 'startAudio'); }),
    stopAudio: vi.fn(async () => { calls.push('stopAudio'); }),
    attachVideo: vi.fn(async (id: number) => { const el = document.createElement('video-player'); el.dataset.user = String(id); return el; }),
    detachVideo: vi.fn(async () => undefined),
  };
  const client = {
    init: vi.fn(async (lang: string, assets: string) => { calls.push(`init:${lang}:${assets}`); }),
    join: vi.fn(async (topic: string, sig: string, name: string) => { calls.push(`join:${topic}:${sig}:${name}`); }),
    getMediaStream: () => stream,
    getAllUser: () => users,
    getCurrentUserInfo: () => me,
    on: vi.fn((e: string, fn: (p: never) => void) => { handlers[e] = fn; }),
    off: vi.fn(),
    leave: vi.fn(async (end?: boolean) => { calls.push(end ? 'end' : 'leave'); }),
  };
  const sdk: ZoomVideoSdk = { createClient: () => client, VideoQuality: { Video_360P: 2, Video_720P: 3 } };
  return { sdk, handlers, calls, users };
}

describe('Zoom Video SDK in the page', () => {
  it('a viewer listens and watches: tiles appear for cameras that are on and come and go', async () => {
    const { sdk, handlers, calls } = fakeZoom([{ userId: 2, displayName: 'Host', bVideoOn: true }]);
    const host = document.createElement('div');
    const people = vi.fn();
    const room = await zoomJoin({ pass: { ...ZOOM_PASS, role: 'viewer' }, userName: 'Rosa', host, publish: false, onPeople: people }, sdk);
    expect(calls.slice(0, 3)).toEqual(['init:en-US:Global', `join:${ZOOM_PASS.topic}:h.p.s:Rosa`, 'listen']);
    const container = host.querySelector('video-player-container')!;
    expect(container.querySelectorAll('video-player')).toHaveLength(1);
    expect(people).toHaveBeenCalledWith(2);
    (handlers['peer-video-state-change'] as (p: unknown) => void)({ action: 'Start', userId: 3 });
    await vi.waitFor(() => expect(container.querySelectorAll('video-player')).toHaveLength(2));
    (handlers['peer-video-state-change'] as (p: unknown) => void)({ action: 'Stop', userId: 2 });
    await vi.waitFor(() => expect(container.querySelectorAll('video-player')).toHaveLength(1));
    await room.setCamera(true); // viewers never publish
    expect(calls).not.toContain('startVideo');
    await room.stop();
    expect(calls.at(-1)).toBe('leave');
    expect(host.querySelector('video-player-container')).toBeNull();
  });

  it('in a meeting everyone can turn their camera on and off; the host can end it for everyone', async () => {
    const { sdk, calls } = fakeZoom();
    const host = document.createElement('div');
    const room = await zoomJoin({ pass: ZOOM_PASS, userName: 'Joseph', host, publish: true }, sdk);
    await room.setCamera(true);
    expect(calls).toContain('startVideo');
    expect(host.querySelectorAll('video-player')).toHaveLength(1);
    await room.setCamera(false);
    expect(calls).toContain('stopVideo');
    expect(host.querySelectorAll('video-player')).toHaveLength(0);
    await room.end();
    expect(calls.at(-1)).toBe('end');
  });

  it('a join Zoom refuses comes back as a plain message and leaves', async () => {
    const { sdk, calls } = fakeZoom();
    const client = sdk.createClient();
    vi.mocked(client.join).mockRejectedValueOnce(new Error('invalid apiKey/sdkKey or signature'));
    await expect(zoomJoin({ pass: ZOOM_PASS, userName: 'x', host: document.createElement('div'), publish: true }, { ...sdk, createClient: () => client })).rejects.toThrow('invalid apiKey/sdkKey or signature');
    expect(calls.at(-1)).toBe('leave');
  });
});

describe('HLS and the Zoom meeting player', () => {
  it('plays HLS natively where the browser can, with hls.js otherwise, and only over https', async () => {
    const native = document.createElement('video');
    native.canPlayType = () => 'maybe';
    await hlsPlay(native, 'https://cdn.example.com/a.m3u8', null);
    expect(native.src).toBe('https://cdn.example.com/a.m3u8');

    const video = document.createElement('video');
    video.canPlayType = () => '';
    const made: { src?: string; media?: unknown; destroyed?: boolean }[] = [];
    class FakeHls { static isSupported() { return true; } state: (typeof made)[number] = {}; constructor() { made.push(this.state); } loadSource(u: string) { this.state.src = u; } attachMedia(v: unknown) { this.state.media = v; } destroy() { this.state.destroyed = true; } }
    const run = await hlsPlay(video, 'https://cdn.example.com/b.m3u8', async () => FakeHls as unknown as HlsSdk);
    expect(made[0]).toMatchObject({ src: 'https://cdn.example.com/b.m3u8', media: video });
    await run.stop();
    expect(made[0]!.destroyed).toBe(true);
    await expect(hlsPlay(video, 'https://cdn.example.com/b.m3u8', null)).rejects.toThrow('This browser can’t play this stream here.');
    await expect(hlsPlay(video, 'http://cdn.example.com/b.m3u8', null)).rejects.toThrow('That stream address can’t be played.');
  });

  it('the Zoom meeting player joins as an attendee, but isn’t loaded (its package needs React 18)', async () => {
    expect(loadZoomMeeting).toBeNull();
    const joined: unknown[] = [];
    const sdk = { createClient: () => ({ init: async () => undefined, join: async (o: unknown) => { joined.push(o); }, leaveMeeting: async () => undefined }) };
    const root = document.createElement('div');
    await zoomMeetingEmbed({ kind: 'zoom-meeting', sdkKey: 'k', signature: 's', meetingNumber: '12345678901', password: 'pw' }, root, 'Rosa', sdk);
    expect(joined[0]).toEqual({ sdkKey: 'k', signature: 's', meetingNumber: '12345678901', password: 'pw', userName: 'Rosa' });
  });
});
