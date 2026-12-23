/**
 * Meetings on Cloudflare Realtime in the browser (Joey, 2026-11-16: workshops and Lounge calls). Plain WebRTC: the
 * member's camera and microphone go out on one connection, everyone else's video comes in on another. Every step goes
 * through the realtime-room function (supabase/functions/realtime-room), which holds the app secret, checks who may
 * join and only ever connects people in the same meeting. About every 10 seconds a heartbeat keeps the seat and lists who
 * is publishing; the server counts the video against the monthly cap itself, from what it connected (never from here).
 */

export type RoomCall = (body: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown> }>;

export interface RoomDeps {
  call: RoomCall;
  createPeer?: (config: RTCConfiguration) => RTCPeerConnection;
  getMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  heartbeatMs?: number;
  /** Sent with each heartbeat: what the others should be told about this browser (a group call's muted and camera off). */
  state?: () => Record<string, unknown>;
  /** Whether the microphone and the camera are on when sharing starts; on unless said otherwise. */
  mic?: boolean;
  camera?: boolean;
}

export interface RoomEvents {
  /** Everyone else's video and sound, by member, whenever it changes, with each member's name for their tile. */
  onPeers(streams: Map<string, MediaStream>, names: Map<string, string>): void;
  /** The call can't go on: the reason in plain words, and whether it has ended for this member (not only its media). */
  onStopped(reason: string, ended: boolean): void;
}

type TrackName = 'audio' | 'video';
interface Peer { profileId: string; name?: string; tracks: TrackName[] }

const GATHER_MS = 2500;

/** Waits until the connection has its network addresses (or a short time has passed), as Cloudflare's examples do. */
export function gathered(pc: RTCPeerConnection, ms = GATHER_MS): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(t); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const t = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

const errorOf = (r: { status: number; body: Record<string, unknown> }, fallback: string) => (typeof r.body.error === 'string' ? r.body.error : fallback);

export class RealtimeRoom {
  private pub: RTCPeerConnection | null = null;
  private rec: RTCPeerConnection | null = null;
  private local: MediaStream | null = null;
  private published = false;
  private sharing: Promise<void> | null = null;
  /** What the member has switched on, kept apart from the tracks, which come later and can be made anew. */
  private micOn: boolean;
  private cameraOn: boolean;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Which member each incoming transceiver belongs to. */
  private midOwner = new Map<string, string>();
  /** Tracks asked for, "profileId/trackName". */
  private pulled = new Set<string>();
  private streams = new Map<string, MediaStream>();
  /** Each member's name, from the heartbeat. */
  private names = new Map<string, string>();
  /** Incoming changes run one at a time: one negotiation per connection. */
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private readonly createPeer: (c: RTCConfiguration) => RTCPeerConnection;
  private readonly getMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;

  constructor(private readonly meetingId: string, private readonly deps: RoomDeps, private readonly events: RoomEvents) {
    this.micOn = deps.mic ?? true;
    this.cameraOn = deps.camera ?? true;
    this.createPeer = deps.createPeer ?? ((c) => new RTCPeerConnection(c));
    this.getMedia = deps.getMedia ?? ((c) => navigator.mediaDevices.getUserMedia(c));
  }

  private send(action: string, extra: Record<string, unknown> = {}) {
    return this.deps.call({ action, meetingId: this.meetingId, ...extra });
  }

  /** Joins without opening the camera: everyone else's video starts arriving. */
  async join(): Promise<void> {
    const r = await this.send('join');
    if (r.status !== 200) throw new Error(errorOf(r, 'The call can’t be joined right now.'));
    const iceServers = Array.isArray(r.body.iceServers) ? (r.body.iceServers as RTCIceServer[]) : [{ urls: 'stun:stun.cloudflare.com:3478' }];
    this.pub = this.createPeer({ iceServers, bundlePolicy: 'max-bundle' });
    this.rec = this.createPeer({ iceServers, bundlePolicy: 'max-bundle' });
    this.rec.addEventListener('track', (e: RTCTrackEvent) => this.onTrack(e));
    await this.beat();
    this.timer = setInterval(() => { void this.beat(); }, this.deps.heartbeatMs ?? 10_000);
  }

  /** The camera on or off. The microphone is left as it is. The first time it goes on, both start being shared. */
  async setCamera(on: boolean): Promise<void> {
    this.cameraOn = on;
    this.applyChoices();
    if (on && !this.published) await this.share();
  }

  /** The microphone on or off, whatever the camera does; kept for when sharing starts, if it hasn't yet. */
  setMicrophone(on: boolean) { this.micOn = on; this.applyChoices(); }

  /** Starts sharing the camera and the microphone, each only as the member has it switched on. Once, however often it's asked. */
  share(): Promise<void> {
    if (this.published) return Promise.resolve();
    this.sharing ??= this.publish().finally(() => { this.sharing = null; });
    return this.sharing;
  }

  /** The one place that switches tracks on or off: sound follows the microphone's button, the picture the camera's. */
  private applyChoices() {
    this.local?.getAudioTracks().forEach((t) => { t.enabled = this.micOn; });
    this.local?.getVideoTracks().forEach((t) => { t.enabled = this.cameraOn; });
  }

  private async publish(): Promise<void> {
    if (!this.pub) throw new Error('Join the call first.');
    const local = await this.getMedia({ audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } });
    // Left while the browser was asking: nothing may stay on.
    if (this.stopped) { local.getTracks().forEach((t) => t.stop()); return; }
    this.local = local;
    this.applyChoices();
    try {
      const tracks: { mid: string; trackName: TrackName }[] = [];
      const transceivers = local.getTracks().map((t) => ({ name: t.kind as TrackName, tr: this.pub!.addTransceiver(t, { direction: 'sendonly' }) }));
      const offer = await this.pub.createOffer();
      await this.pub.setLocalDescription(offer);
      await gathered(this.pub);
      for (const { name, tr } of transceivers) if (tr.mid) tracks.push({ mid: tr.mid, trackName: name });
      const r = await this.send('publish', { offer: this.pub.localDescription, tracks });
      if (r.status !== 200 || !r.body.sessionDescription) throw new Error(errorOf(r, 'Your camera couldn’t be shared. Try again.'));
      await this.pub.setRemoteDescription(r.body.sessionDescription as RTCSessionDescriptionInit);
      this.published = true;
    } catch (e) {
      local.getTracks().forEach((t) => t.stop());
      this.local = null;
      throw e;
    }
  }

  /** Tells the others now, not at the next heartbeat (someone muted, or turned their camera off). */
  tell() { if (this.timer) void this.beat(); }

  /** The member's own camera, for their own tile. */
  localStream(): MediaStream | null { return this.local; }

  /** Video feeds this browser receives (the server keeps its own count for the cap). */
  receivedStreams(): number { return [...this.pulled].filter((k) => k.endsWith('/video')).length; }

  private async beat(): Promise<void> {
    if (this.stopped) return;
    const r = await this.send('heartbeat', this.deps.state?.() ?? {}).catch(() => null);
    if (!r) return;
    if (r.status !== 200) {
      if (r.body.ended === true || r.status === 403) await this.stop(errorOf(r, 'The meeting has ended.'), true);
      return;
    }
    if (r.body.atCap === true) { await this.stop('This month’s video allowance is used up, so the call has stopped. Meetings can start again next month.'); return; }
    const peers = (Array.isArray(r.body.peers) ? r.body.peers : []) as Peer[];
    let renamed = false;
    for (const p of peers) {
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'A member';
      if (this.names.get(p.profileId) !== name) { this.names.set(p.profileId, name); renamed = true; }
    }
    if (renamed && this.streams.size) this.emit();
    await this.reconcile(peers);
  }

  /** Pull new people's tracks; let go of people who left. */
  private reconcile(peers: Peer[]) {
    return this.enqueue(async () => {
      const want = new Set(peers.flatMap((p) => p.tracks.map((t) => `${p.profileId}/${t}`)));
      const gone = [...this.pulled].filter((k) => !want.has(k));
      if (gone.length) {
        const goneOwners = new Set(gone.map((k) => k.split('/')[0] ?? ''));
        const mids = [...this.midOwner].filter(([, owner]) => goneOwners.has(owner)).map(([mid]) => mid);
        gone.forEach((k) => this.pulled.delete(k));
        mids.forEach((m) => this.midOwner.delete(m));
        goneOwners.forEach((o) => { if (![...this.pulled].some((k) => k.startsWith(`${o}/`))) { this.streams.delete(o); this.names.delete(o); } });
        if (mids.length) await this.send('close', { mids });
        this.emit();
      }
      const fresh = [...want].filter((k) => !this.pulled.has(k)).map((k) => { const [profileId = '', trackName = ''] = k.split('/'); return { profileId, trackName }; });
      if (fresh.length) await this.pull(fresh);
    });
  }

  private async pull(tracks: { profileId: string; trackName: string }[]) {
    if (!this.rec) return;
    const r = await this.send('pull', { tracks });
    if (r.status !== 200) return;
    for (const t of (Array.isArray(r.body.tracks) ? r.body.tracks : []) as { mid?: string; trackName?: string; profileId?: string | null; error?: string }[]) {
      if (t.mid && t.profileId && !t.error) { this.midOwner.set(t.mid, t.profileId); this.pulled.add(`${t.profileId}/${t.trackName}`); }
    }
    if (r.body.requiresImmediateRenegotiation === true && r.body.sessionDescription) {
      await this.rec.setRemoteDescription(r.body.sessionDescription as RTCSessionDescriptionInit);
      const answer = await this.rec.createAnswer();
      await this.rec.setLocalDescription(answer);
      await gathered(this.rec);
      await this.send('renegotiate', { answer: this.rec.localDescription });
    }
  }

  private onTrack(e: RTCTrackEvent) {
    const owner = e.transceiver.mid ? this.midOwner.get(e.transceiver.mid) : undefined;
    if (!owner) return;
    const stream = this.streams.get(owner) ?? new MediaStream();
    stream.addTrack(e.track);
    this.streams.set(owner, stream);
    this.emit();
  }

  private emit() { this.events.onPeers(new Map(this.streams), new Map(this.names)); }

  private enqueue<T>(job: () => Promise<T>): Promise<T | undefined> {
    const next = this.queue.then(job, job).catch(() => undefined);
    this.queue = next;
    return next;
  }

  /** Leave the call: camera off, connections closed, seat given back. */
  async leave(): Promise<void> {
    await this.stop(null);
    await this.send('leave').catch(() => null);
  }

  private async stop(reason: string | null, ended = false) {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.local?.getTracks().forEach((t) => t.stop());
    this.pub?.close();
    this.rec?.close();
    this.streams.clear();
    this.events.onPeers(new Map(), new Map());
    if (reason) this.events.onStopped(reason, ended);
  }
}
