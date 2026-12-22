/**
 * The two sounds of a call (MSG-004; owner, Dec 22, 2026: "we need a ring sound when someone calls."), made here from plain
 * sine waves: nobody's ringtone and nothing licensed. Each is one round that repeats without a click, because it starts and
 * ends in silence.
 *  - ring: a warm, bell-like figure of five notes, played twice, then a pause. For the person being called.
 *  - ringback: two soft, low hums, then a longer pause. For the caller, while it says "Calling…".
 */
export type RingKind = 'ring' | 'ringback';
export const ROUND_SECONDS: Record<RingKind, number> = { ring: 3.2, ringback: 3.6 };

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
