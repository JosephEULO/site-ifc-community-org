/**
 * Makes a meeting's recording in the host's browser (REC-001), because Cloudflare Realtime doesn't record: everyone who agreed
 * is drawn into one 1280 by 720 picture with their names, a shared screen large, and their sound mixed into one track. It is
 * sent 5 MB at a time while it runs, so a browser that closes loses only the last part. For meetings only.
 */
export interface RecordSource { id: string; name: string; stream: MediaStream; screen?: boolean }
export interface RecorderDeps {
  /** Who is in the picture now: only people who agreed. */
  sources: () => RecordSource[];
  send: (n: number, part: Blob, last: boolean) => Promise<{ ok: true } | { ok: false; over: boolean }>;
  /** It can't go on (the parts don't arrive, or the service takes no more). */
  onFailed: () => void;
}

export const PART_BYTES = 5 * 1024 * 1024;
const SIZE = { width: 1280, height: 720 };
const FPS = 15;
/** About half a gigabyte an hour. */
const BITS = { videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 64_000 };
/** The newest pictures wait here before they are sent, so what came after someone changed their mind never leaves the browser. */
export const HOLD_MS = 8_000;
const RETRIES = [1_000, 3_000, 10_000, 30_000];

/** MP4 first, where the browser makes it (Safari, newer Chrome and Edge): it plays everywhere. WebM doesn't on older iPhones. */
const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm'];
export function recordingType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

export interface Place { id: string; x: number; y: number; width: number; height: number }
/** Where everyone goes: a grid; with a shared screen, that large on the left and the people in a column. */
export function placesFor(sources: { id: string; screen?: boolean }[], size = SIZE): Place[] {
  const screen = sources.find((s) => s.screen);
  const people = sources.filter((s) => !s.screen);
  if (screen) {
    const side = people.length ? 240 : 0;
    const tall = people.length ? Math.min(135, Math.floor(size.height / people.length)) : 0;
    const top = Math.floor((size.height - tall * people.length) / 2);
    return [{ id: screen.id, x: 0, y: 0, width: size.width - side, height: size.height }, ...people.map((p, i) => ({ id: p.id, x: size.width - side, y: top + i * tall, width: side, height: tall }))];
  }
  const columns = Math.max(1, Math.ceil(Math.sqrt(people.length)));
  const rows = Math.max(1, Math.ceil(people.length / columns));
  const w = Math.floor(size.width / columns); const h = Math.floor(size.height / rows);
  return people.map((p, i) => ({ id: p.id, x: (i % columns) * w, y: Math.floor(i / columns) * h, width: w, height: h }));
}

/** Holds the newest pieces back, and cuts the rest into parts of exactly PART_BYTES; the last may be smaller. */
export class Parts {
  private held: { blob: Blob; at: number }[] = [];
  private ready = new Blob([]);
  constructor(private readonly size = PART_BYTES, private readonly holdMs = HOLD_MS) {}
  add(blob: Blob, at: number) { if (blob.size) this.held.push({ blob, at }); }
  /** The parts that are complete by now. */
  take(now: number): Blob[] {
    this.release((p) => p.at <= now - this.holdMs);
    return this.cut();
  }
  /** Everything up to `until`, and nothing after it: the full parts, then what is left (null when nothing is). */
  end(until: number): { full: Blob[]; rest: Blob | null } {
    this.release((p) => p.at <= until);
    this.held = [];
    const full = this.cut();
    const rest = this.ready.size ? this.ready : null;
    this.ready = new Blob([]);
    return { full, rest };
  }
  private release(ok: (p: { at: number }) => boolean) {
    const upTo = this.held.findIndex((p) => !ok(p));
    const go = upTo === -1 ? this.held : this.held.slice(0, upTo);
    if (go.length) { this.ready = new Blob([this.ready, ...go.map((p) => p.blob)]); this.held = this.held.slice(go.length); }
  }
  private cut(): Blob[] {
    const out: Blob[] = [];
    while (this.ready.size >= this.size) { out.push(this.ready.slice(0, this.size)); this.ready = this.ready.slice(this.size); }
    return out;
  }
}

export class MeetingRecorder {
  private readonly canvas = document.createElement('canvas');
  private readonly pen: CanvasRenderingContext2D;
  private readonly audio = new AudioContext();
  private readonly mix = this.audio.createMediaStreamDestination();
  private readonly pictures = new Map<string, { stream: MediaStream; video: HTMLVideoElement }>();
  private readonly sounds = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  private readonly parts = new Parts();
  private readonly recorder: MediaRecorder;
  private clock: { stop(): void } | null = null;
  private sending: Promise<void> = Promise.resolve();
  private sent = 0;
  private failed = false;

  constructor(private readonly deps: RecorderDeps, type: string) {
    this.canvas.width = SIZE.width; this.canvas.height = SIZE.height;
    const pen = this.canvas.getContext('2d', { alpha: false });
    if (!pen) throw new Error('This browser can’t record.');
    this.pen = pen;
    this.draw();
    const out = this.canvas.captureStream(FPS);
    this.mix.stream.getAudioTracks().forEach((t) => out.addTrack(t));
    this.recorder = new MediaRecorder(out, { mimeType: type, ...BITS });
    this.recorder.addEventListener('dataavailable', (e) => { this.parts.add(e.data, Date.now()); this.queue(this.parts.take(Date.now())); });
  }

  start() {
    void this.audio.resume().catch(() => undefined);
    // Silence, always: with nobody on a microphone the sound track would stay empty, and the browser then writes nothing at all.
    const quiet = this.audio.createConstantSource();
    quiet.offset.value = 0;
    quiet.connect(this.mix);
    quiet.start();
    this.clock = ticker(1000 / FPS, () => this.draw());
    this.recorder.start(1000);
  }

  /** Stops, sends the rest up to `overForMs` ago, and says whether everything arrived. */
  async stop(overForMs = 0): Promise<boolean> {
    const until = overForMs ? Date.now() - overForMs : Infinity;
    if (this.recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => { this.recorder.addEventListener('stop', () => resolve(), { once: true }); this.recorder.stop(); });
    }
    this.clock?.stop();
    this.pictures.forEach((p) => { p.video.srcObject = null; });
    this.pictures.clear();
    void this.audio.close().catch(() => undefined);
    const { full, rest } = this.parts.end(until);
    this.queue(full);
    if (rest) this.queue([rest], true);
    await this.sending;
    return !this.failed;
  }

  private queue(parts: Blob[], last = false) {
    for (const part of parts) this.sending = this.sending.then(() => this.send(part, last));
  }

  private async send(part: Blob, last: boolean) {
    if (this.failed) return;
    for (let i = 0; ; i++) {
      const r = await this.deps.send(this.sent + 1, part, last);
      if (r.ok) { this.sent += 1; return; }
      const wait = RETRIES[i];
      if (r.over || wait === undefined) { this.failed = true; this.deps.onFailed(); return; }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  private video(s: RecordSource): HTMLVideoElement {
    const had = this.pictures.get(s.id);
    if (had?.stream === s.stream) return had.video;
    const video = had?.video ?? document.createElement('video');
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.srcObject = s.stream;
    void video.play().catch(() => undefined);
    this.pictures.set(s.id, { stream: s.stream, video });
    return video;
  }

  private draw() {
    const sources = this.deps.sources();
    const here = new Set(sources.map((s) => s.id));
    for (const [id, p] of this.pictures) if (!here.has(id)) { p.video.srcObject = null; this.pictures.delete(id); }
    this.listen(sources);
    const g = this.pen;
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, SIZE.width, SIZE.height);
    for (const place of placesFor(sources)) {
      const s = sources.find((x) => x.id === place.id)!;
      const video = this.video(s);
      const on = s.stream.getVideoTracks().some((t) => t.enabled && !t.muted) && video.videoWidth > 0;
      const gap = 4; const w = place.width - gap * 2; const h = place.height - gap * 2;
      g.fillStyle = '#1b1b20'; g.fillRect(place.x + gap, place.y + gap, w, h);
      if (on) {
        // Whole, never stretched or cropped.
        const k = Math.min(w / video.videoWidth, h / video.videoHeight);
        const vw = video.videoWidth * k; const vh = video.videoHeight * k;
        g.drawImage(video, place.x + gap + (w - vw) / 2, place.y + gap + (h - vh) / 2, vw, vh);
      }
      if (s.screen) continue;
      g.font = '600 18px sans-serif'; g.textBaseline = 'middle';
      const name = s.name.length > 28 ? `${s.name.slice(0, 27)}…` : s.name;
      g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(place.x + 10, place.y + place.height - 40, g.measureText(name).width + 16, 28);
      g.fillStyle = '#fff'; g.fillText(name, place.x + 18, place.y + place.height - 26);
    }
  }

  private listen(sources: RecordSource[]) {
    const now = new Set(sources.flatMap((s) => s.stream.getAudioTracks()));
    for (const [t, node] of this.sounds) if (!now.has(t)) { node.disconnect(); this.sounds.delete(t); }
    for (const t of now) if (!this.sounds.has(t)) { const node = this.audio.createMediaStreamSource(new MediaStream([t])); node.connect(this.mix); this.sounds.set(t, node); }
  }
}

/** Ticks from a worker: a page in a background tab is slowed to one tick a second, and the host may well be in another tab. */
function ticker(ms: number, tick: () => void): { stop(): void } {
  try {
    const worker = new Worker(new URL('./recorderClock.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = tick;
    worker.postMessage(ms);
    return { stop: () => worker.terminate() };
  } catch {
    const i = setInterval(tick, ms);
    return { stop: () => clearInterval(i) };
  }
}
