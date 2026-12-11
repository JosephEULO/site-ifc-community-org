/**
 * The camera side in the browser, with fakes only: the pass adapter's answers, WHIP publishing and WHEP playing over a
 * fake peer connection and fetch, and the replay upload. Nothing here opens a camera or reaches Cloudflare or Agora.
 */
import { describe, expect, it } from 'vitest';
import { CAMERA_NOT_CONNECTED, passCameraAdapter, uploadReplay, whepPlay, whipPublish, type WebRtcDeps } from './camera';

const WHIP = 'https://customer-testcode1.cloudflarestream.com/secretkey0123456789/webRTC/publish';
const WHEP = 'https://customer-testcode1.cloudflarestream.com/signed.token.here/webRTC/play';

class FakePeer extends EventTarget {
  static last: FakePeer;
  transceivers: { what: unknown; direction: string }[] = [];
  localDescription: { sdp: string } | null = null;
  remote: { type: string; sdp: string } | null = null;
  iceGatheringState = 'complete';
  closed = false;
  constructor() { super(); FakePeer.last = this; }
  addTransceiver(what: unknown, init: { direction: string }) { this.transceivers.push({ what, direction: init.direction }); }
  async createOffer() { return { type: 'offer', sdp: 'v=0 offer' }; }
  async setLocalDescription(d: { sdp: string }) { this.localDescription = d; }
  async setRemoteDescription(d: { type: string; sdp: string }) { this.remote = d; }
  close() { this.closed = true; }
}

function deps(status = 201) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const d: WebRtcDeps = {
    RTCPeerConnection: FakePeer as unknown as typeof RTCPeerConnection,
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(init?.method === 'POST' ? 'v=0 answer' : null, { status: init?.method === 'POST' ? status : 200, headers: { Location: '/resource/abc' } });
    }) as unknown as typeof fetch,
    iceWaitMs: 5,
  };
  return { d, calls };
}

const fakeStream = { getTracks: () => [{ kind: 'video' }, { kind: 'audio' }] } as unknown as MediaStream;

describe('the pass adapter', () => {
  it('accepts a Stream or Agora pass and passes on “Not connected yet”', async () => {
    const sent: Record<string, string>[] = [];
    const answers = [
      { status: 200, body: { role: 'host', credentials: { kind: 'whip', whipUrl: WHIP } } },
      { status: 200, body: { role: 'viewer', credentials: { kind: 'agora', appId: 'a', channel: 'c', uid: '1', token: '007x', clientRole: 'audience' } } },
      { status: 200, body: { role: 'viewer', credentials: { kind: 'whep', whepUrl: 'https://evil.example/play' } } },
      { status: 503, body: { error: 'Not connected yet: Cloudflare Stream Live (camera Live).' } },
      { status: 500, body: {} },
    ];
    const adapter = passCameraAdapter(async (body) => { sent.push(body); return answers.shift()!; });
    expect(await adapter.join('s1')).toEqual({ ok: true, role: 'host', credentials: { kind: 'whip', whipUrl: WHIP } });
    expect(await adapter.join('s1')).toMatchObject({ ok: true, credentials: { kind: 'agora', clientRole: 'audience' } });
    expect(await adapter.join('s1')).toEqual({ ok: false, error: CAMERA_NOT_CONNECTED }); // an address off Stream's host is refused
    expect(await adapter.join('s1')).toEqual({ ok: false, error: 'Not connected yet: Cloudflare Stream Live (camera Live).' });
    expect(await adapter.join('s1')).toEqual({ ok: false, error: CAMERA_NOT_CONNECTED });
    expect(sent[0]).toEqual({ action: 'pass', sessionId: 's1' });
  });

  it('asks for the replay upload address and tidies up as the host', async () => {
    const sent: Record<string, string>[] = [];
    const adapter = passCameraAdapter(async (body) => {
      sent.push(body);
      return body.action === 'replay-upload' ? { status: 200, body: { uploadUrl: 'https://upload.videodelivery.net/abc' } } : { status: 200, body: { ok: true } };
    });
    expect(await adapter.replayUpload('s1')).toEqual({ ok: true, uploadUrl: 'https://upload.videodelivery.net/abc' });
    await adapter.finish('s1');
    expect(sent.map((b) => b.action)).toEqual(['replay-upload', 'finish']);
  });
});

describe('WebRTC', () => {
  it('publishes the camera to the WHIP address and deletes the session on stop', async () => {
    const { d, calls } = deps();
    const p = await whipPublish(WHIP, fakeStream, d);
    const pc = FakePeer.last;
    expect(pc.transceivers.map((t) => t.direction)).toEqual(['sendonly', 'sendonly']);
    expect(calls[0]).toMatchObject({ url: WHIP, init: { method: 'POST', body: 'v=0 offer', headers: { 'Content-Type': 'application/sdp' } } });
    expect(pc.remote).toEqual({ type: 'answer', sdp: 'v=0 answer' });
    await p.stop();
    expect(pc.closed).toBe(true);
    expect(calls[1]).toMatchObject({ url: 'https://customer-testcode1.cloudflarestream.com/resource/abc', init: { method: 'DELETE' } });
  });

  it('plays a WHEP address receive-only, and gives up cleanly when the stream doesn’t answer', async () => {
    const { d } = deps();
    await whepPlay(WHEP, () => undefined, d);
    expect(FakePeer.last.transceivers).toEqual([{ what: 'video', direction: 'recvonly' }, { what: 'audio', direction: 'recvonly' }]);
    const bad = deps(404);
    await expect(whepPlay(WHEP, () => undefined, bad.d)).rejects.toThrow(/didn’t answer/);
    expect(FakePeer.last.closed).toBe(true);
  });
});

describe('the replay upload', () => {
  it('goes only to Stream’s upload host, as one form post', async () => {
    const posted: { url: string; body: unknown }[] = [];
    const f = (async (url: string, init: RequestInit) => { posted.push({ url, body: init.body }); return new Response(null, { status: 200 }); }) as unknown as typeof fetch;
    await uploadReplay('https://upload.videodelivery.net/abc', new Blob(['x'], { type: 'video/webm' }), f);
    expect(posted[0]?.url).toBe('https://upload.videodelivery.net/abc');
    expect((posted[0]?.body as FormData).get('file')).toBeInstanceOf(Blob);
    await expect(uploadReplay('https://evil.example/upload', new Blob(['x']), f)).rejects.toThrow(/can’t be used/);
    expect(posted).toHaveLength(1);
  });
});
