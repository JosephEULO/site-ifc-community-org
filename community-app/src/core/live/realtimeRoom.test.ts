/** Meetings on Cloudflare Realtime in the browser, with a fake function and fake peer connections only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealtimeRoom, type RoomCall } from './realtimeRoom';

class FakePeer extends EventTarget {
  static all: FakePeer[] = [];
  iceGatheringState = 'complete';
  localDescription: { type: string; sdp: string } | null = null;
  remote: unknown = null;
  closed = false;
  transceivers: { mid: string; track: unknown }[] = [];
  constructor() { super(); FakePeer.all.push(this); }
  addTransceiver(track: unknown) { const t = { mid: String(this.transceivers.length), track }; this.transceivers.push(t); return t; }
  async createOffer() { return { type: 'offer', sdp: 'v=0 offer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'v=0 answer' }; }
  async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; }
  async setRemoteDescription(d: unknown) { this.remote = d; }
  close() { this.closed = true; }
}

const fakeTrack = (kind: string) => ({ kind, enabled: true, stopped: false, stop() { this.stopped = true; } });
const fakeStream = () => {
  const tracks = [fakeTrack('audio'), fakeTrack('video')];
  return { getTracks: () => tracks, getAudioTracks: () => tracks.filter((t) => t.kind === 'audio') } as unknown as MediaStream;
};

function setup(answers: (body: Record<string, unknown>) => { status: number; body: Record<string, unknown> }) {
  FakePeer.all = [];
  const calls: Record<string, unknown>[] = [];
  const call: RoomCall = async (body) => { calls.push(body); return answers(body); };
  const peers = vi.fn();
  const stopped = vi.fn();
  const room = new RealtimeRoom('m1', {
    call, heartbeatMs: 60_000,
    createPeer: () => new FakePeer() as unknown as RTCPeerConnection,
    getMedia: async () => fakeStream(),
  }, { onPeers: peers, onStopped: stopped });
  return { room, calls, peers, stopped };
}

afterEach(() => vi.useRealTimers());

describe('RealtimeRoom', () => {
  it('refuses to join with the function’s reason', async () => {
    const { room } = setup(() => ({ status: 403, body: { error: 'This month’s video allowance is used up.' } }));
    await expect(room.join()).rejects.toThrow(/allowance/);
  });

  it('joins, pulls everyone publishing and answers the renegotiation', async () => {
    const { room, calls } = setup((b) => {
      if (b.action === 'heartbeat') return { status: 200, body: { peers: [{ profileId: 'p2', name: 'Maya Lin', tracks: ['audio', 'video'] }] } };
      if (b.action === 'pull') return { status: 200, body: { tracks: [{ mid: '0', trackName: 'audio', profileId: 'p2' }, { mid: '1', trackName: 'video', profileId: 'p2' }], requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: 'v=0 x' } } };
      return { status: 200, body: {} };
    });
    await room.join();
    await vi.waitFor(() => expect(calls.some((c) => c.action === 'renegotiate')).toBe(true));
    expect(calls.map((c) => c.action)).toEqual(['join', 'heartbeat', 'pull', 'renegotiate']);
    expect(calls.every((c) => c.meetingId === 'm1')).toBe(true);
    expect(calls[2]!.tracks).toEqual([{ profileId: 'p2', trackName: 'audio' }, { profileId: 'p2', trackName: 'video' }]);
    expect((calls[3]!.answer as { type: string }).type).toBe('answer');
    expect(room.receivedStreams()).toBe(1);
  });

  it('names each tile after the member', async () => {
    vi.stubGlobal('MediaStream', class { tracks: unknown[] = []; addTrack(t: unknown) { this.tracks.push(t); } });
    const { room, peers } = setup((b) => {
      if (b.action === 'heartbeat') return { status: 200, body: { peers: [{ profileId: 'p2', name: 'Maya Lin', tracks: ['video'] }] } };
      if (b.action === 'pull') return { status: 200, body: { tracks: [{ mid: '4', trackName: 'video', profileId: 'p2' }] } };
      return { status: 200, body: {} };
    });
    await room.join();
    await vi.waitFor(() => expect(room.receivedStreams()).toBe(1));
    const receiving = FakePeer.all[1]!;
    const event = Object.assign(new Event('track'), { transceiver: { mid: '4' }, track: { kind: 'video' } });
    receiving.dispatchEvent(event);
    const [streams, names] = peers.mock.calls.at(-1)! as [Map<string, unknown>, Map<string, string>];
    expect([...streams.keys()]).toEqual(['p2']);
    expect(names.get('p2')).toBe('Maya Lin');
    await room.leave();
    vi.unstubAllGlobals();
  });

  it('lets go of someone who left', async () => {
    let present = true;
    const { room, calls } = setup((b) => {
      if (b.action === 'heartbeat') return { status: 200, body: { peers: present ? [{ profileId: 'p2', tracks: ['video'] }] : [] } };
      if (b.action === 'pull') return { status: 200, body: { tracks: [{ mid: '3', trackName: 'video', profileId: 'p2' }] } };
      return { status: 200, body: {} };
    });
    vi.useFakeTimers();
    await room.join();
    await vi.waitFor(() => expect(room.receivedStreams()).toBe(1));
    present = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(calls.some((c) => c.action === 'close')).toBe(true));
    expect(calls.find((c) => c.action === 'close')?.mids).toEqual(['3']);
    expect(room.receivedStreams()).toBe(0);
    await room.leave();
  });

  it('publishes the camera with its offer and track names', async () => {
    const { room, calls } = setup((b) => (b.action === 'publish' ? { status: 200, body: { sessionDescription: { type: 'answer', sdp: 'v=0 a' } } } : { status: 200, body: { peers: [] } }));
    await room.join();
    await room.setCamera(true);
    const pub = calls.find((c) => c.action === 'publish')!;
    expect(pub.tracks).toEqual([{ mid: '0', trackName: 'audio' }, { mid: '1', trackName: 'video' }]);
    expect((pub.offer as { type: string }).type).toBe('offer');
    await room.setCamera(false);
    expect(room.localStream()!.getTracks().every((t) => !t.enabled)).toBe(true);
  });

  it('stops at the monthly cap and closes everything', async () => {
    const { room, stopped } = setup((b) => (b.action === 'heartbeat' ? { status: 200, body: { atCap: true } } : { status: 200, body: {} }));
    await room.join();
    expect(stopped).toHaveBeenCalledWith(expect.stringMatching(/allowance/), false);
    expect(FakePeer.all.every((p) => p.closed)).toBe(true);
  });

  it('gives the seat back on leave', async () => {
    const { room, calls } = setup(() => ({ status: 200, body: { peers: [] } }));
    await room.join();
    await room.setCamera(true).catch(() => undefined);
    await room.leave();
    expect(calls.at(-1)?.action).toBe('leave');
    expect(FakePeer.all.every((p) => p.closed)).toBe(true);
  });
});
