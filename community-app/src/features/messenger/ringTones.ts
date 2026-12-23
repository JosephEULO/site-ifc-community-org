/**
 * The sounds of a call (MSG-004; owner, Dec 22, 2026: "we need a ring sound when someone calls.", then "can you make an Indie
 * Film Collective ringtone?"). The person called hears that ringtone, RING_FILE: a clapperboard snap and seven notes, original,
 * made by scripts/audio/ifc-ring-slate.py. The other two are made here from plain sine waves, nothing licensed; each is one
 * round that repeats without a click, because it starts and ends in silence.
 *  - ring: a warm, bell-like figure of five notes, played twice, then a pause. Only when the file can't be loaded.
 *  - ringback: two soft, low hums, then a longer pause. For the caller, while it says "Calling…".
 */
export type RingKind = 'ring' | 'ringback';
export const ROUND_SECONDS: Record<RingKind, number> = { ring: 3.2, ringback: 3.6 };

/** One round of the ringtone; a changed sound gets a new name. */
export const RING_FILE = '/audio/calls/ifc-ring-slate-v1.mp3';
export const RING_FILE_SECONDS = 4.2;

/**
 * Exactly one round out of the decoded file. An MP3 has a little silence added at each end, which some browsers remove and
 * others don't, so the round is taken from the snap it opens with: repeated, it keeps time and has no gap.
 */
export function oneRound(file: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(RING_FILE_SECONDS * rate));
  const snap = file.findIndex((v) => Math.abs(v) > 0.05);
  if (snap < 0) throw new Error('silent file');
  // A millisecond before the snap, where it is still quiet.
  const from = Math.max(0, snap - Math.round(rate / 1000));
  out.set(file.subarray(from, from + out.length));
  // It starts from nothing (in half a millisecond, before the snap) and ends in nothing, so the repeat doesn't click.
  const rise = Math.round(rate / 2000);
  for (let i = 0; i < rise; i++) out[i]! *= i / rise;
  const fade = Math.round(rate * 0.01);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  return out;
}

const FIGURE = [587.33, 880, 739.99, 987.77, 880]; // D5 A5 F#5 B5 A5
const clampFade = (t: number, attack: number) => Math.min(1, t / attack);

/** A soft struck bell: the note, its octave and a quiet higher partial that dies away first. */
const bell = (t: number, hz: number) => (t < 0 ? 0
  : clampFade(t, 0.006) * (Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * 5.5) + 0.32 * Math.sin(4 * Math.PI * hz * t) * Math.exp(-t * 8) + 0.1 * Math.sin(2 * Math.PI * hz * 4.02 * t) * Math.exp(-t * 16)));

/** A hum that swells and fades, `length` seconds long. */
const hum = (t: number, length: number) => (t < 0 || t > length ? 0
  : Math.sin((Math.PI * t) / length) ** 0.6 * (Math.sin(2 * Math.PI * 329.63 * t) + 0.7 * Math.sin(2 * Math.PI * 415.3 * t)));

/** One round as samples between -1 and 1. */
export function ringSamples(kind: RingKind, rate: number): Float32Array<ArrayBuffer> {
  const seconds = ROUND_SECONDS[kind];
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    let v = 0;
    if (kind === 'ring') {
      for (let round = 0; round < 2; round++) FIGURE.forEach((hz, n) => { v += bell(t - round * 0.95 - n * 0.15, hz); });
      v *= 0.3;
    } else {
      v = 0.09 * (hum(t, 0.7) + hum(t - 0.95, 0.7));
    }
    // The last moment fades to nothing, so the repeat doesn't click.
    out[i] = Math.max(-1, Math.min(1, v)) * Math.min(1, (seconds - t) / 0.05);
  }
  return out;
}
