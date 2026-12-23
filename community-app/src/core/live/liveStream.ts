/**
 * Live from the camera over Cloudflare Realtime (LIVE-004), in the browser. Plain WebRTC: the host sends the camera and
 * sound once (LiveHost); each viewer has a connection of their own that only receives (LiveViewer). Every step goes
 * through POST /live/realtime on the data service, which holds the app secret, asks again who may watch, keeps the viewer
 * limit and counts the video. When the network changes, both sides connect again by themselves.
 */
import { gathered, type RoomCall } from './realtimeRoom';

export interface LiveStreamDeps {
  call: RoomCall;
  createPeer?: (config: RTCConfiguration) => RTCPeerConnection;
  /** How often this side checks in: viewers every 30 seconds, the host every 15. */
  beatMs?: number;
  /** The first wait before trying again; it doubles up to 15 seconds. */
  retryMs?: number;
  /** How long a wobbling connection gets to recover by itself. */
  settleMs?: number;
}

/** The most the host's picture uses. With sound it stays under the 0.6 GB an hour that the monthly count allows for each viewer. */
export const LIVE_VIDEO_BITS = 1_200_000;
const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const errorOf = (body: Record<string, unknown>) => (typeof body.error === 'string' ? body.error : undefined);
type Answer = Awaited<ReturnType<RoomCall>>;

/** What both sides share: one connection at a time, watched, and made again when it breaks. */
abstract class LiveLink {
  protected pc: RTCPeerConnection | null = null;
  protected ended = false;
  protected readonly createPeer: (c: RTCConfiguration) => RTCPeerConnection;
  private beatTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private busy = false;
  /** Asked to connect again while already connecting. */
  private again = false;

  constructor(protected readonly sessionId: string, protected readonly deps: LiveStreamDeps, private readonly defaultBeatMs: number) {
    this.createPeer = deps.createPeer ?? ((c) => new RTCPeerConnection(c));
  }

  /** One try at connecting. 'retry' comes back later, longer each time; 'later' keeps its own time. */
  protected abstract attempt(): Promise<'done' | 'retry' | { later: number }>;
  protected abstract beat(): Promise<void>;
  protected abstract onReconnecting(): void;

  protected send(action: string, extra: Record<string, unknown> = {}): Promise<Answer> {
    return this.deps.call({ action, sessionId: this.sessionId, ...extra });
  }

  protected begin() {
    this.beatTimer = setInterval(() => { if (!this.busy) void this.beat().catch(() => undefined); }, this.deps.beatMs ?? this.defaultBeatMs);
    globalThis.window?.addEventListener('online', this.onOnline);
  }

  private onOnline = () => { this.tries = 0; void this.reconnect(); };

  /** Watches a connection: a break is given a moment to heal, then the connection is made again. */
  protected watchPeer(pc: RTCPeerConnection) {
    pc.addEventListener('connectionstatechange', () => {
      if (pc !== this.pc || this.ended) return;
      if (pc.connectionState === 'connected') { this.tries = 0; if (this.settleTimer) clearTimeout(this.settleTimer); this.settleTimer = null; }
      else if (pc.connectionState === 'failed') void this.reconnect();
      else if (pc.connectionState === 'disconnected' && !this.settleTimer) {
        this.settleTimer = setTimeout(() => { this.settleTimer = null; if (pc === this.pc && pc.connectionState !== 'connected') void this.reconnect(); }, this.deps.settleMs ?? 4000);
      }
    });
  }

  protected async reconnect(): Promise<void> {
    if (this.ended) return;
    this.onReconnecting();
    await this.connect();
  }

  protected async connect(): Promise<void> {
    if (this.ended) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    let result: Awaited<ReturnType<LiveLink['attempt']>>;
    try { result = await this.attempt(); } catch { result = 'retry'; }
    this.busy = false;
    if (this.ended) return;
    if (this.again) { this.again = false; if (result === 'done') result = 'retry'; }
    if (result === 'done') return;
    const wait = typeof result === 'object' ? result.later : Math.min((this.deps.retryMs ?? 1000) * 2 ** this.tries, 15_000);
    if (result === 'retry') this.tries += 1;
    this.retryTimer = setTimeout(() => { void this.connect(); }, wait);
  }

  /** Swaps in a new connection; the old one is closed. */
  protected usePeer(pc: RTCPeerConnection | null) { const old = this.pc; this.pc = pc; if (old && old !== pc) old.close(); }

  protected finish() {
    this.ended = true;
    if (this.beatTimer) clearInterval(this.beatTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.settleTimer) clearTimeout(this.settleTimer);
    globalThis.window?.removeEventListener('online', this.onOnline);
    this.usePeer(null);
  }
}

export interface HostStatus { viewers: number; viewerLimit: number; nearLimit: boolean; liveAtCap: boolean; liveGb: number; liveCap: number }
export interface HostEvents {
  onStatus(status: HostStatus): void;
  onConnection(state: 'connected' | 'reconnecting'): void;
  /** The broadcast can't go on (ended, or the month's video used up): the reason in plain words. */
  onStopped(reason: string): void;
}

/** The host: sends the camera and sound, once, however many are watching. */
export class LiveHost extends LiveLink {
  private live = false;
  constructor(sessionId: string, private readonly camera: MediaStream, deps: LiveStreamDeps, private readonly events: HostEvents) { super(sessionId, deps, 15_000); }

  /** Starts sending. A first try that fails is told to the host; after that it reconnects by itself. */
  async start(): Promise<void> {
    await this.publish();
    this.live = true;
    this.begin();
    await this.beat().catch(() => undefined);
  }

  private async publish() {
    const pc = this.createPeer({ iceServers: STUN, bundlePolicy: 'max-bundle' });
    try {
      const sending = this.camera.getTracks().map((track) => ({
        name: track.kind, tr: pc.addTransceiver(track, { direction: 'sendonly', ...(track.kind === 'video' ? { sendEncodings: [{ maxBitrate: LIVE_VIDEO_BITS }] } : {}) }),
      }));
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      const r = await this.send('publish', { offer: pc.localDescription, tracks: sending.filter((s) => s.tr.mid).map((s) => ({ mid: s.tr.mid, trackName: s.name })) });
      if (r.status !== 200 || !r.body.sessionDescription) {
        const reason = errorOf(r.body) ?? 'Your camera couldn’t be shared. Try again.';
        if (this.live && (r.body.ended === true || r.body.atCap === true)) this.stopped(reason);
        throw new Error(reason);
      }
      if (this.ended) { pc.close(); return; }
      this.usePeer(pc);
      this.watchPeer(pc);
      await pc.setRemoteDescription(r.body.sessionDescription as RTCSessionDescriptionInit);
      this.events.onConnection('connected');
    } catch (e) {
      if (this.pc !== pc) pc.close();
      throw e;
    }
  }

  protected async attempt(): Promise<'done' | 'retry'> { await this.publish(); return 'done'; }
  protected onReconnecting() { this.events.onConnection('reconnecting'); }

  protected async beat() {
    const r = await this.send('beat');
    if (this.ended) return;
    if (r.status === 403 || r.body.atCap === true) { this.stopped(errorOf(r.body) ?? 'The broadcast has stopped.'); return; }
    if (r.status !== 200) return;
    const b = r.body;
    this.events.onStatus({
      viewers: Number(b.viewers ?? 0), viewerLimit: Number(b.viewerLimit ?? 0), nearLimit: b.nearLimit === true, liveAtCap: b.liveAtCap === true,
      liveGb: Number(b.liveGb ?? 0), liveCap: Number(b.liveCap ?? 0),
    });
  }

  private stopped(reason: string) { if (this.ended) return; this.finish(); this.events.onStopped(reason); }

  async stop(): Promise<void> {
    if (this.ended) return;
    this.finish();
    await this.send('stop').catch(() => undefined);
  }
}

/** waiting: the host's camera isn't on. full: every seat is taken (asked again by itself). ended and capped: over, for good. */
export type ViewerState = 'connecting' | 'waiting' | 'playing' | 'reconnecting' | 'full' | 'capped' | 'ended' | 'failed';
export interface ViewerEvents { onStream(stream: MediaStream): void; onState(state: ViewerState, reason?: string): void }

/** How long until someone waiting for the camera, or for a free seat, asks again. */
const WAIT_MS = 5000;
const FULL_MS = 20_000;

/** A viewer: receives, and can't send. */
export class LiveViewer extends LiveLink {
  private played = false;
  private quiet: ReturnType<typeof setTimeout> | null = null;
  constructor(sessionId: string, deps: LiveStreamDeps, private readonly events: ViewerEvents) { super(sessionId, deps, 30_000); }

  start(): void { this.events.onState('connecting'); this.begin(); void this.connect(); }

  protected async attempt(): Promise<'done' | 'retry' | { later: number }> {
    const r = await this.send('watch');
    if (this.ended) return 'done';
    if (r.body.waiting === true) { this.usePeer(null); this.events.onState('waiting'); return { later: this.deps.retryMs ?? WAIT_MS }; }
    if (r.body.full === true) { this.usePeer(null); this.events.onState('full'); return { later: this.deps.retryMs ?? FULL_MS }; }
    if (r.body.atCap === true) return this.over('capped', errorOf(r.body));
    if (r.status === 403 || r.status === 404) return this.over('ended', errorOf(r.body));
    if (r.status !== 200 || !r.body.sessionDescription) { this.events.onState('failed', errorOf(r.body)); return 'retry'; }
    const pc = this.createPeer({ iceServers: Array.isArray(r.body.iceServers) ? (r.body.iceServers as RTCIceServer[]) : STUN, bundlePolicy: 'max-bundle' });
    this.usePeer(pc);
    this.watchPeer(pc);
    const stream = new MediaStream();
    pc.addEventListener('track', (e: RTCTrackEvent) => {
      if (pc !== this.pc) return;
      stream.addTrack(e.track);
      // A picture that stops arriving often means the host connected again: ask at once instead of at the next beat.
      e.track.addEventListener('mute', () => { this.quiet ??= setTimeout(() => { this.quiet = null; if (pc === this.pc && e.track.muted) void this.beat().catch(() => undefined); }, 3000); });
      this.played = true;
      this.events.onStream(stream);
      this.events.onState('playing');
    });
    await pc.setRemoteDescription(r.body.sessionDescription as RTCSessionDescriptionInit);
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    const a = await this.send('answer', { answer: pc.localDescription });
    if (a.status !== 200) { this.events.onState('failed', errorOf(a.body)); return 'retry'; }
    return 'done';
  }

  private over(state: 'capped' | 'ended', reason?: string): 'done' { this.finish(); this.events.onState(state, reason); return 'done'; }
  protected onReconnecting() { this.events.onState(this.played ? 'reconnecting' : 'connecting'); }

  protected async beat() {
    if (!this.pc) return;
    const r = await this.send('beat');
    if (this.ended) return;
    if (r.status === 403) { this.over('ended', errorOf(r.body)); return; }
    if (r.body.again === true || r.body.waiting === true) await this.reconnect();
  }

  async stop(): Promise<void> {
    if (this.quiet) clearTimeout(this.quiet);
    if (this.ended) return;
    this.finish();
    await this.send('leave').catch(() => undefined);
  }
}
