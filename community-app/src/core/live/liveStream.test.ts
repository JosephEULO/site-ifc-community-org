/** Live from the camera over Cloudflare Realtime (LIVE-004), with a fake data service and fake connections only. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomCall } from './realtimeRoom';
import { LIVE_VIDEO_BITS, LiveHost, LiveViewer } from './liveStream';

class FakePeer extends EventTarget {
  static all: FakePeer[] = [];
  iceGatheringState = 'complete'; connectionState = 'new'; closed = false;
  localDescription: unknown = null; remote: unknown = null;
  added: { mid: string; track: unknown; init: Record<string, unknown> }[] = [];
  constructor() { super(); FakePeer.all.push(this); }
  addTransceiver(track: unknown, init: Record<string, unknown>) { const t = { mid: String(this.added.length), track, init }; this.added.push(t); return t; }
  async createOffer() { return { type: 'offer', sdp: 'v=0 offer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'v=0 answer' }; }
  async setLocalDescription(d: unknown) { this.localDescription = d; }
  async setRemoteDescription(d: unknown) { this.remote = d; }
  close() { this.closed = true; }
  goes(state: string) { this.connectionState = state; this.dispatchEvent(new Event('connectionstatechange')); }
  receive(kind = 'video') { const track = Object.assign(new EventTarget(), { kind, muted: false }); this.dispatchEvent(Object.assign(new Event('track'), { track })); return track; }
}
type Reply = { status: number; body: Record<string, unknown> };
const ANSWER: Reply = { status: 200, body: { sessionDescription: { type: 'answer', sdp: 'v=0' } } };
const OFFER: Reply = { status: 200, body: { sessionDescription: { type: 'offer', sdp: 'v=0' }, iceServers: [] } };
const OK: Reply = { status: 200, body: { ok: true } };
const camera = () => ({ getTracks: () => [{ kind: 'video' }, { kind: 'audio' }] }) as unknown as MediaStream;

function deps(answers: (action: string, nth: number) => Reply) {
  const calls: Record<string, unknown>[] = [];
  const call: RoomCall = async (body) => { calls.push(body); return answers(String(body.action), calls.filter((c) => c.action === body.action).length); };
  return { calls, count: (a: string) => calls.filter((c) => c.action === a).length, call, retryMs: 5, settleMs: 5, beatMs: 60_000, createPeer: () => new FakePeer() as unknown as RTCPeerConnection };
}
const last = () => FakePeer.all.at(-1)!;

beforeEach(() => { FakePeer.all = []; vi.stubGlobal('MediaStream', class { tracks: unknown[] = []; addTrack(t: unknown) { this.tracks.push(t); } }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('LiveHost', () => {
  const events = () => ({ onStatus: vi.fn(), onConnection: vi.fn(), onStopped: vi.fn() });

  it('sends the camera and sound once, within the size each viewer is counted at, and hears how many are watching', async () => {
    const d = deps((a) => (a === 'publish' ? ANSWER : a === 'beat' ? { status: 200, body: { viewers: 3, viewerLimit: 100, nearLimit: true, liveGb: 330, liveCap: 400 } } : OK));
    const e = events();
    const host = new LiveHost('s1', camera(), d, e);
    await host.start();
    expect(FakePeer.all).toHaveLength(1);
    expect(d.calls[0]).toMatchObject({ action: 'publish', sessionId: 's1', tracks: [{ mid: '0', trackName: 'video' }, { mid: '1', trackName: 'audio' }] });
    expect(last().added[0]!.init).toEqual({ direction: 'sendonly', sendEncodings: [{ maxBitrate: LIVE_VIDEO_BITS }] });
    expect(e.onStatus).toHaveBeenCalledWith({ viewers: 3, viewerLimit: 100, nearLimit: true, liveAtCap: false, liveGb: 330, liveCap: 400 });
    // Video and 64 kbit/s of sound, with a twentieth for packet headers, stays under 0.6 GB an hour.
    expect((LIVE_VIDEO_BITS + 64_000) * 1.05 * 3600 / 8 / 1e9).toBeLessThan(0.6);
    await host.stop();
    expect(d.calls.at(-1)!.action).toBe('stop');
    expect(last().closed).toBe(true);
  });

  it('tells the host why a first try failed, and closes what it opened', async () => {
    const d = deps(() => ({ status: 503, body: { error: 'Not set up.' } }));
    await expect(new LiveHost('s1', camera(), d, events()).start()).rejects.toThrow('Not set up.');
    expect(last().closed).toBe(true);
  });

  it('connects again when the network changes, and keeps trying', async () => {
    const d = deps((a, nth) => (a === 'publish' ? (nth === 2 ? { status: 502, body: {} } : ANSWER) : OK));
    const e = events();
    const host = new LiveHost('s1', camera(), d, e);
    await host.start();
    const first = last();
    first.goes('failed');
    await vi.waitFor(() => expect(d.count('publish')).toBe(3));
    await vi.waitFor(() => expect(e.onConnection.mock.calls.map((c) => c[0])).toEqual(['connected', 'reconnecting', 'connected']));
    expect(first.closed).toBe(true);
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(d.count('publish')).toBe(4));
    await host.stop();
    window.dispatchEvent(new Event('online'));
    expect(d.count('publish')).toBe(4);
  });

  it('stops, with the reason, when the month’s video is used up', async () => {
    const d = deps((a) => (a === 'publish' ? ANSWER : { status: 200, body: { atCap: true, error: 'Used up.' } }));
    const e = events();
    await new LiveHost('s1', camera(), d, e).start();
    expect(e.onStopped).toHaveBeenCalledExactlyOnceWith('Used up.');
    expect(last().closed).toBe(true);
  });
});

describe('LiveViewer', () => {
  const run = (d: ReturnType<typeof deps>) => {
    const states: string[] = []; const streams: unknown[] = [];
    const viewer = new LiveViewer('s1', d, { onStream: (s) => streams.push(s), onState: (s) => { if (states.at(-1) !== s) states.push(s); } });
    viewer.start();
    return { viewer, states, streams };
  };

  it('waits for the camera, then plays; it only ever answers, and never adds a track of its own', async () => {
    const d = deps((a, nth) => (a === 'watch' ? (nth === 1 ? { status: 200, body: { waiting: true } } : OFFER) : OK));
    const { viewer, states, streams } = run(d);
    await vi.waitFor(() => expect(d.count('answer')).toBe(1));
    expect((d.calls.find((c) => c.action === 'answer')!.answer as { type: string }).type).toBe('answer');
    expect(last().added).toEqual([]);
    last().receive('video'); last().receive('audio');
    expect(states).toEqual(['connecting', 'waiting', 'playing']);
    expect((streams.at(-1) as { tracks: unknown[] }).tracks).toHaveLength(2);
    await viewer.stop();
    expect([d.calls.at(-1)!.action, last().closed]).toEqual(['leave', true]);
  });

  it('a full Live asks again by itself; ended and used up are final', async () => {
    const full = deps((a, nth) => (a === 'watch' && nth < 3 ? { status: 403, body: { full: true } } : a === 'watch' ? OFFER : OK));
    const one = run(full);
    await vi.waitFor(() => expect(full.count('answer')).toBe(1));
    expect(one.states).toEqual(['connecting', 'full']);
    await one.viewer.stop();
    for (const [body, state] of [[{ ended: true }, 'ended'], [{ atCap: true }, 'capped']] as const) {
      const d = deps(() => ({ status: 403, body }));
      const r = run(d);
      await vi.waitFor(() => expect(r.states.at(-1)).toBe(state));
      await new Promise((r2) => setTimeout(r2, 30));
      expect(d.count('watch')).toBe(1);
    }
  });

  it('a wobble that heals is left alone; one that doesn’t, a failure and a new broadcast all connect again', async () => {
    // The data service says "again" once, when this test is ready for it.
    let again = false;
    const d = deps((a) => { if (a !== 'beat' || !again) return a === 'watch' ? OFFER : OK; again = false; return { status: 200, body: { again: true } }; });
    const { viewer, states } = run({ ...d, beatMs: 20 } as typeof d);
    await vi.waitFor(() => expect(d.count('answer')).toBe(1));
    last().receive();
    last().goes('disconnected'); last().goes('connected');
    await new Promise((r) => setTimeout(r, 15));
    expect(d.count('watch')).toBe(1);
    again = true;
    await vi.waitFor(() => expect(d.count('answer')).toBe(2)); // the beat said: again
    expect(states).toEqual(['connecting', 'playing', 'reconnecting']);
    last().goes('disconnected');
    await vi.waitFor(() => expect(d.count('answer')).toBe(3));
    last().goes('failed');
    await vi.waitFor(() => expect(d.count('answer')).toBe(4));
    expect(FakePeer.all.filter((p) => !p.closed)).toHaveLength(1);
    await viewer.stop();
  });

  it('a page that closes while connecting leaves nothing open', async () => {
    let answer: (r: Reply) => void = () => {};
    const d = deps(() => OK);
    const slow = { ...d, call: ((b) => (b.action === 'watch' ? new Promise<Reply>((r) => { answer = r; }) : d.call(b))) as RoomCall };
    const { viewer } = run(slow as typeof d);
    await viewer.stop();
    answer(OFFER);
    await new Promise((r) => setTimeout(r, 10));
    expect(FakePeer.all).toEqual([]);
    expect(d.count('answer')).toBe(0);
  });
});
