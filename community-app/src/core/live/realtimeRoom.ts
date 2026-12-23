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
  /** Asks which screen or window to share; the browser's own chooser unless said otherwise. */
  getScreen?: () => Promise<MediaStream>;
}

/** The screen being shared in the call: by whom, and its picture once it has arrived (never for your own). */
export interface RoomScreen { id: string; profileId: string; name: string; mine: boolean; stream: MediaStream | null }

/** What the meeting says about being recorded (REC-001): asked for, running, or just over. Never there for a call. */
export interface RecordingNews {
  id: string; status: 'asking' | 'recording' | 'over'; isHost: boolean; host?: string; agreed?: boolean; keepDays?: number;
  /** For the host: who hasn't answered, who agreed, and whether every page shows the sign. */
  waitingFor?: string[]; people?: string[]; everyoneTold?: boolean;
  /** Once it is over: why, whether it had started, and how long ago. */
  reason?: string; wasOn?: boolean; overForMs?: number;
}
/** A meeting that is being recorded, seen from its door: agree first. */
export interface RecordingDoor { id: string; host: string; keepDays: number }
export class MustAgree extends Error { constructor(message: string, readonly recording: RecordingDoor) { super(message); } }

export interface RoomEvents {
  /** Someone asked to record this meeting, it is being recorded, or that is over (REC-001). */
  onRecording?(news: RecordingNews | null): void;
  /** This member isn't connected any more until they agree to the recording. */
  onMustAgree?(recording: RecordingDoor): void;
  /** Someone started or stopped sharing their screen (MSG-005), or its picture arrived. */
  onScreen?(screen: RoomScreen | null): void;
  /** Everyone else's video and sound, by member, whenever it changes, with each member's name for their tile. */
  onPeers(streams: Map<string, MediaStream>, names: Map<string, string>): void;
  /** The call can't go on: the reason in plain words, and whether it has ended for this member (not only its media). */
  onStopped(reason: string, ended: boolean): void;
}

type TrackName = 'audio' | 'video';
interface Peer { profileId: string; name?: string; tracks: TrackName[] }

interface ScreenNews { id: string; profileId: string; name: string }

const GATHER_MS = 2500;

/** Whether this browser can share a screen. Phones and tablets can't, even where the function is there. */
export function canShareScreen(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') return false;
  const mobile = (navigator as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile;
  return !mobile && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
/** Sharp enough to read, and never more than the monthly count assumes for one video (about 0.6 GB an hour). */
const SCREEN_LIMITS: RTCRtpEncodingParameters = { maxBitrate: 1_300_000, maxFramerate: 15 };
const chooseScreen = () => navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } }, audio: false });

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

const doorOf = (body: Record<string, unknown>) => (body.needsConsent === true && body.recording ? (body.recording as RecordingDoor) : null);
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
  /** What each incoming transceiver carries: "profileId/audio", "profileId/video" or "profileId/screen:shareId". */
  private midKey = new Map<string, string>();
  private midTrack = new Map<string, MediaStreamTrack>();
  /** My own shared screen: on its own connection, so it can't disturb the camera and microphone. */
  private myScreen: { id: string; pc: RTCPeerConnection; stream: MediaStream } | null = null;
  private startingScreen = false;
  /** Someone else's shared screen, as the last heartbeat said. */
  private theirScreen: ScreenNews | null = null;
  private screenStream: MediaStream | null = null;
  /** Tracks asked for, by the same keys. */
  private pulled = new Set<string>();
  private streams = new Map<string, MediaStream>();
  /** Each member's name, from the heartbeat. */
  private names = new Map<string, string>();
  /** Incoming changes run one at a time: one negotiation per connection. */
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private iceServers: RTCIceServer[] = [];
  private everyMs = 0;
  private recording: RecordingNews | null = null;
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
    const door = doorOf(r.body);
    if (door) throw new MustAgree(errorOf(r, 'You can join once you agree.'), door);
    if (r.status !== 200) throw new Error(errorOf(r, 'The call can’t be joined right now.'));
    const iceServers = this.iceServers = Array.isArray(r.body.iceServers) ? (r.body.iceServers as RTCIceServer[]) : [{ urls: 'stun:stun.cloudflare.com:3478' }];
    this.pub = this.createPeer({ iceServers, bundlePolicy: 'max-bundle' });
    this.rec = this.createPeer({ iceServers, bundlePolicy: 'max-bundle' });
    this.rec.addEventListener('track', (e: RTCTrackEvent) => this.onTrack(e));
    await this.beat();
    // The first word may already have asked for more often.
    if (!this.everyMs) this.beatEvery(this.deps.heartbeatMs ?? 10_000);
  }

  /** Asks the meeting for its news now, after this member did something about its recording. */
  refresh() { void this.beat(); }

  private beatEvery(ms: number) {
    if (this.everyMs === ms || this.stopped) return;
    this.everyMs = ms;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => { void this.beat(); }, ms);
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
  receivedStreams(): number { return [...this.pulled].filter((k) => k.endsWith('/video') || k.includes('/screen:')).length; }

  /**
   * Shares a screen the member chooses. False when they closed the browser's chooser without choosing. It ends with
   * stopScreen, with the browser's own Stop, or when the server says the place is no longer theirs.
   */
  async shareScreen(): Promise<boolean> {
    if (this.myScreen || this.startingScreen || this.stopped) return Boolean(this.myScreen);
    this.startingScreen = true;
    let stream: MediaStream | null = null;
    let pc: RTCPeerConnection | null = null;
    let claimed = false;
    try {
      try { stream = await (this.deps.getScreen ?? chooseScreen)(); } catch (e) {
        if (e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return false;
        throw e;
      }
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error('No screen was chosen.');
      if (this.stopped) throw new Error('The call has ended.');
      // Text stays sharp rather than smooth.
      track.contentHint = 'detail';
      let ended = false;
      track.addEventListener('ended', () => { ended = true; void this.stopScreen(); });
      pc = this.createPeer({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
      const tr = pc.addTransceiver(track, { direction: 'sendonly', sendEncodings: [SCREEN_LIMITS] });
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      const r = await this.send('screen-start', { offer: pc.localDescription, mid: tr.mid });
      if (r.status !== 200 || !r.body.sessionDescription) throw Object.assign(new Error(errorOf(r, 'Your screen couldn’t be shared. Try again.')), { busy: r.body.code === 'busy' });
      claimed = true;
      await pc.setRemoteDescription(r.body.sessionDescription as RTCSessionDescriptionInit);
      // Stopped, or left, while it was connecting.
      if (ended || this.stopped) throw Object.assign(new Error('Screen sharing has stopped.'), { ended: true });
      const mine = { id: String(r.body.shareId), pc, stream };
      pc.addEventListener('connectionstatechange', () => { if (mine.pc.connectionState === 'failed' && this.myScreen === mine) void this.stopScreen(); });
      this.myScreen = mine;
      this.emitScreen();
      return true;
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      pc?.close();
      if (claimed) await this.send('screen-stop').catch(() => null);
      if (e instanceof Error && 'ended' in e) return false;
      throw e;
    } finally {
      this.startingScreen = false;
    }
  }

  /** My own shared screen's picture, for the recording of a meeting I host. */
  myScreenStream(): MediaStream | null { return this.myScreen?.stream ?? null; }

  /** Stops sharing my screen, here first and then for everyone. */
  async stopScreen(): Promise<void> {
    if (!this.myScreen) return;
    this.dropMyScreen();
    this.emitScreen();
    await this.send('screen-stop').catch(() => null);
  }

  private dropMyScreen() {
    this.myScreen?.stream.getTracks().forEach((t) => t.stop());
    this.myScreen?.pc.close();
    this.myScreen = null;
  }

  private emitScreen() {
    const theirs = this.theirScreen;
    this.events.onScreen?.(this.myScreen ? { id: this.myScreen.id, profileId: '', name: '', mine: true, stream: null }
      : theirs ? { ...theirs, mine: false, stream: this.screenStream } : null);
  }

  private async beat(): Promise<void> {
    if (this.stopped) return;
    const sharing = this.myScreen;
    const r = await this.send('heartbeat', this.deps.state?.() ?? {}).catch(() => null);
    if (!r) return;
    if (r.status !== 200) {
      const door = doorOf(r.body);
      if (door) this.events.onMustAgree?.(door);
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
    const recording = (r.body.recording ?? null) as RecordingNews | null;
    if (recording || this.recording) { this.recording = recording; this.events.onRecording?.(recording); }
    // While a recording is asked for or running, everybody hears of a change within three seconds.
    this.beatEvery(recording && recording.status !== 'over' ? Math.min(3_000, this.deps.heartbeatMs ?? 10_000) : this.deps.heartbeatMs ?? 10_000);
    const screen = (r.body.screen ?? null) as ScreenNews | null;
    // The place is no longer mine (the switch went off, or this browser was away too long): stop showing my screen.
    if (sharing && this.myScreen === sharing && screen?.id !== sharing.id) { this.dropMyScreen(); this.emitScreen(); }
    // My own, told back to me (also from another tab), is nothing to receive: the server never connects it.
    const theirs = screen && screen.id !== sharing?.id && screen.id !== this.myScreen?.id ? screen : null;
    if (theirs?.id !== this.theirScreen?.id) { this.theirScreen = theirs; this.screenStream = null; if (!this.myScreen) this.emitScreen(); }
    await this.reconcile(peers);
  }

  /** Pull new people's tracks; let go of people who left. */
  private reconcile(peers: Peer[]) {
    return this.enqueue(async () => {
      const want = new Set(peers.flatMap((p) => p.tracks.map((t) => `${p.profileId}/${t}`)));
      if (this.theirScreen) want.add(`${this.theirScreen.profileId}/screen:${this.theirScreen.id}`);
      const gone = [...this.pulled].filter((k) => !want.has(k));
      if (gone.length) {
        const mids = [...this.midKey].filter(([, key]) => gone.includes(key)).map(([mid]) => mid);
        gone.forEach((k) => this.pulled.delete(k));
        for (const m of mids) {
          const owner = (this.midKey.get(m) ?? '').split('/')[0] ?? '';
          const track = this.midTrack.get(m);
          if (track) this.streams.get(owner)?.removeTrack?.(track);
          this.midKey.delete(m); this.midTrack.delete(m);
        }
        for (const o of new Set(gone.map((k) => k.split('/')[0] ?? ''))) {
          if (![...this.pulled].some((k) => k.startsWith(`${o}/`) && !k.includes('/screen:'))) { this.streams.delete(o); this.names.delete(o); }
        }
        if (mids.length) await this.send('close', { mids });
        this.emit();
      }
      const fresh = [...want].filter((k) => !this.pulled.has(k)).map((k) => { const [profileId = '', name = ''] = k.split('/'); return { profileId, trackName: name.split(':')[0] ?? '', key: k }; });
      if (fresh.length) await this.pull(fresh);
    });
  }

  private async pull(tracks: { profileId: string; trackName: string; key: string }[]) {
    if (!this.rec) return;
    const r = await this.send('pull', { tracks: tracks.map(({ profileId, trackName }) => ({ profileId, trackName })) });
    if (r.status !== 200) return;
    for (const t of (Array.isArray(r.body.tracks) ? r.body.tracks : []) as { mid?: string; trackName?: string; profileId?: string | null; error?: string }[]) {
      const key = tracks.find((x) => x.profileId === t.profileId && x.trackName === t.trackName)?.key;
      if (t.mid && key && !t.error) { this.midKey.set(t.mid, key); this.pulled.add(key); }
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
    const mid = e.transceiver.mid;
    const [owner, name] = (mid ? this.midKey.get(mid) ?? '' : '').split('/');
    if (!mid || !owner) return;
    if (name?.startsWith('screen:')) {
      if (name !== `screen:${this.theirScreen?.id}`) return;
      this.screenStream = new MediaStream([e.track]);
      if (!this.myScreen) this.emitScreen();
      return;
    }
    this.midTrack.set(mid, e.track);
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
    if (this.recording) { this.recording = null; this.events.onRecording?.(null); }
    this.local?.getTracks().forEach((t) => t.stop());
    this.dropMyScreen();
    this.theirScreen = null;
    this.screenStream = null;
    this.events.onScreen?.(null);
    this.pub?.close();
    this.rec?.close();
    this.streams.clear();
    this.events.onPeers(new Map(), new Map());
    if (reason) this.events.onStopped(reason, ended);
  }
}
