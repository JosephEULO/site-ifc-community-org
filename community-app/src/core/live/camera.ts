/**
 * Live from the camera (plan section 2l item 12). The host's and viewers' screens talk to a CameraAdapter; the provider
 * behind it is Cloudflare Stream Live (the default) or Agora, which the Super Admin picks in Admin, Live (Joey,
 * 2026-11-13). The preview uses the demo adapter (no camera is opened, nothing is sent). The real site asks the live-pass
 * Edge Function for a short-lived pass, which answers "Not connected yet" until the chosen provider's secrets are set.
 *
 * Cloudflare Stream Live runs on plain WebRTC: the host's browser publishes to a WHIP address and viewers play a signed
 * WHEP address (whipPublish and whepPlay below). Stream doesn't record WebRTC, so the host's browser records its own
 * camera (recordCamera) and uploads it to Stream as the replay (uploadReplay). Agora needs Agora's browser SDK, which
 * isn't added yet: an Agora pass arrives, but the screen says the player isn't added.
 */
export type CameraCredentials =
  | { kind: 'whip'; whipUrl: string }
  | { kind: 'whep'; whepUrl: string }
  | { kind: 'agora'; appId: string; channel: string; uid: string; token: string; clientRole: 'host' | 'audience' };

export type CameraJoin = { ok: true; role: 'host' | 'viewer'; credentials?: CameraCredentials } | { ok: false; error: string };

export interface CameraAdapter {
  readonly name: string;
  /** False while nothing can actually be broadcast or watched. */
  readonly connected: boolean;
  readonly label: string;
  /** Ask for a pass for this session (host or viewer). */
  join(sessionId: string): Promise<CameraJoin>;
  /** Host only: a one-time address to upload the replay recording to. */
  replayUpload(sessionId: string): Promise<{ ok: true; uploadUrl: string } | { ok: false; error: string }>;
  /** Host only, before ending: tidy up at the provider. */
  finish(sessionId: string): Promise<void>;
}

export const CAMERA_NOT_CONNECTED = 'Not connected yet: Live from the camera. It runs on Cloudflare Stream Live (or Agora) once switched on, so nothing is broadcast yet.';
export const AGORA_PLAYER_MISSING = 'This session runs on Agora, and Agora’s player isn’t added to the site yet.';

export const demoCameraAdapter: CameraAdapter = {
  name: 'demo',
  connected: false,
  label: 'Preview only: no camera is opened and nothing is broadcast.',
  async join() { return { ok: true, role: 'viewer' }; },
  async replayUpload() { return { ok: false, error: 'Preview only: nothing is uploaded.' }; },
  async finish() {},
};

type Call = (body: Record<string, string>) => Promise<{ status: number; body: Record<string, unknown> }>;

function isCredentials(v: unknown): v is CameraCredentials {
  const c = v as Record<string, unknown> | null;
  if (!c || typeof c !== 'object') return false;
  if (c.kind === 'whip') return typeof c.whipUrl === 'string' && /^https:\/\/customer-[a-z0-9]+\.cloudflarestream\.com\//.test(c.whipUrl);
  if (c.kind === 'whep') return typeof c.whepUrl === 'string' && /^https:\/\/customer-[a-z0-9]+\.cloudflarestream\.com\//.test(c.whepUrl);
  if (c.kind === 'agora') return ['appId', 'channel', 'uid', 'token'].every((k) => typeof c[k] === 'string') && (c.clientRole === 'host' || c.clientRole === 'audience');
  return false;
}

/** The real site: the live-pass function decides the role and hands out the provider's pass. */
export function passCameraAdapter(call: Call): CameraAdapter {
  return {
    name: 'live-pass',
    connected: true,
    label: 'Live from the camera.',
    async join(sessionId) {
      const { status, body } = await call({ action: 'pass', sessionId });
      if (status === 200 && (body.role === 'host' || body.role === 'viewer') && isCredentials(body.credentials)) {
        return { ok: true, role: body.role, credentials: body.credentials };
      }
      return { ok: false, error: typeof body.error === 'string' ? body.error : CAMERA_NOT_CONNECTED };
    },
    async replayUpload(sessionId) {
      const { status, body } = await call({ action: 'replay-upload', sessionId });
      if (status === 200 && typeof body.uploadUrl === 'string') return { ok: true, uploadUrl: body.uploadUrl };
      return { ok: false, error: typeof body.error === 'string' ? body.error : 'The replay can’t be uploaded right now.' };
    },
    async finish(sessionId) { await call({ action: 'finish', sessionId }); },
  };
}

// WebRTC: WHIP (publish) and WHEP (play) -------------------------------------------------------------------------

export interface WebRtcDeps {
  fetch: typeof fetch;
  RTCPeerConnection: typeof RTCPeerConnection;
  /** How long to wait for network candidates before sending the offer. */
  iceWaitMs?: number;
}

const browserDeps = (): WebRtcDeps => ({ fetch: (...a) => fetch(...a), RTCPeerConnection: globalThis.RTCPeerConnection });

function iceGathered(pc: RTCPeerConnection, ms: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

async function negotiate(pc: RTCPeerConnection, url: string, deps: WebRtcDeps): Promise<{ stop: () => Promise<void> }> {
  await pc.setLocalDescription(await pc.createOffer());
  await iceGathered(pc, deps.iceWaitMs ?? 2000);
  const res = await deps.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: pc.localDescription?.sdp ?? '' });
  if (res.status !== 201 && res.status !== 200) { pc.close(); throw new Error('The stream didn’t answer. Try again.'); }
  await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
  const location = res.headers.get('Location');
  const resource = location ? new URL(location, url).toString() : null;
  return {
    async stop() {
      pc.close();
      if (resource && new URL(resource).origin === new URL(url).origin) await deps.fetch(resource, { method: 'DELETE' }).catch(() => undefined);
    },
  };
}

/** Publish the host's camera and microphone to a WHIP address. */
export async function whipPublish(whipUrl: string, stream: MediaStream, deps: WebRtcDeps = browserDeps()): Promise<{ stop: () => Promise<void> }> {
  const pc = new deps.RTCPeerConnection({ bundlePolicy: 'max-bundle' });
  for (const track of stream.getTracks()) pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
  return negotiate(pc, whipUrl, deps);
}

/** Play a WHEP address; onStream gets the incoming picture and sound. */
export async function whepPlay(whepUrl: string, onStream: (s: MediaStream) => void, deps: WebRtcDeps = browserDeps()): Promise<{ stop: () => Promise<void> }> {
  const pc = new deps.RTCPeerConnection({ bundlePolicy: 'max-bundle' });
  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.addTransceiver('audio', { direction: 'recvonly' });
  pc.addEventListener('track', (e) => { const s = (e as RTCTrackEvent).streams[0]; if (s) onStream(s); });
  return negotiate(pc, whepUrl, deps);
}

// The replay -------------------------------------------------------------------------------------------------------

/** Record the host's own camera while live; stop() gives the recording. */
export function recordCamera(stream: MediaStream, Recorder: typeof MediaRecorder = globalThis.MediaRecorder): { stop: () => Promise<Blob> } {
  const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find((t) => Recorder.isTypeSupported?.(t)) ?? '';
  const recorder = new Recorder(stream, type ? { mimeType: type } : undefined);
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (e) => { const d = (e as BlobEvent).data; if (d && d.size) chunks.push(d); });
  recorder.start(10_000);
  return {
    stop: () => new Promise((resolve) => {
      recorder.addEventListener('stop', () => resolve(new Blob(chunks, { type: recorder.mimeType || type || 'video/webm' })), { once: true });
      recorder.stop();
    }),
  };
}

/** Send the recording straight to Cloudflare Stream (a one-time address from replayUpload). */
export async function uploadReplay(uploadUrl: string, recording: Blob, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  if (!/^https:\/\/upload\.(videodelivery\.net|cloudflarestream\.com)\//.test(uploadUrl)) throw new Error('That upload address can’t be used.');
  const form = new FormData();
  form.append('file', recording, recording.type.includes('mp4') ? 'replay.mp4' : 'replay.webm');
  const res = await fetcher(uploadUrl, { method: 'POST', body: form });
  if (!res.ok) throw new Error('The replay didn’t finish uploading.');
}
