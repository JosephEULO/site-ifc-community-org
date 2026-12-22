import { useEffect, useRef, useState } from 'react';
import { RING_MS } from '@/core/messenger';
import { ringSamples, type RingKind } from './ringTones';

/**
 * Playing the ring (MSG-004). One sound at a time in this tab, never longer than a ring lasts, and never an error: where the
 * browser won't play it (nobody has clicked or tapped the page yet), the call simply shows without sound.
 */
type AudioSession = { type: string };
const session = () => (navigator as Navigator & { audioSession?: AudioSession }).audioSession;

let ctx: AudioContext | null = null;
let stopCurrent: (() => void) | null = null;

function context(): AudioContext | null {
  try {
    if (!ctx || ctx.state === 'closed') {
      const Make = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      ctx = Make ? new Make() : null;
    }
    // Suspended until the first click or tap; an iPhone also interrupts it (a phone call, another app).
    if (ctx && ctx.state !== 'running') void Promise.resolve(ctx.resume()).catch(() => undefined);
  } catch { ctx = null; }
  return ctx;
}

/** Whether a sound would be heard right now. */
export const soundReady = () => ctx?.state === 'running';

/** Browsers allow sound only after the member has clicked, tapped or typed: get ready on the first one. */
export function unlockSoundOnFirstUse(): () => void {
  const events = ['pointerup', 'touchend', 'keydown', 'click'] as const;
  const off = () => events.forEach((e) => window.removeEventListener(e, go, true));
  function go() { if (context()?.state === 'running') off(); }
  events.forEach((e) => window.addEventListener(e, go, true));
  return off;
}

const VIBRATE = [350, 150, 350];

/** Starts one sound and stops whatever was playing. The answer stops it, as does the end of the ring. */
export function startRing(kind: RingKind): () => void {
  stopCurrent?.();
  let source: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;
  let buzz: ReturnType<typeof setInterval> | null = null;
  // An iPhone plays web sounds by its audio session. "ambient" is the polite kind: the silent switch mutes it and music
  // carries on. It is put back afterwards, so the call itself gets the microphone and speaker as usual.
  const s = session();
  const was = s?.type;
  try { if (s) s.type = 'ambient'; } catch { /* not allowed here */ }
  try {
    const c = context();
    if (c) {
      const samples = ringSamples(kind, c.sampleRate);
      const buffer = c.createBuffer(1, samples.length, c.sampleRate);
      buffer.copyToChannel(samples, 0);
      source = c.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      gain = c.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(c.destination);
      source.start();
    }
  } catch { source = null; }
  if (kind === 'ring') {
    const shake = () => { try { navigator.vibrate?.(VIBRATE); } catch { /* not allowed yet */ } };
    shake();
    buzz = setInterval(shake, 2_000);
  }
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(limit);
    if (buzz) { clearInterval(buzz); try { navigator.vibrate?.(0); } catch { /* nothing to stop */ } }
    try { source?.stop(); } catch { /* never started */ }
    try { source?.disconnect(); gain?.disconnect(); } catch { /* already gone */ }
    try { if (s && was !== undefined) s.type = was; } catch { /* leave it */ }
    if (stopCurrent === stop) stopCurrent = null;
  };
  const limit = setTimeout(stop, RING_MS);
  stopCurrent = stop;
  return stop;
}

/** For tests. */
export function resetSound() { stopCurrent?.(); ctx = null; }

/** The caller's side: plays while `on`. */
export function useRing(kind: RingKind, on: boolean) {
  useEffect(() => (on ? startRing(kind) : undefined), [kind, on]);
}

/**
 * The called side, with the app open in several tabs: the tabs share a lock, so one rings, and if that one is closed the next
 * takes over. A tab whose sound is still blocked waits a moment, so one that can be heard goes first.
 */
const LOCK = 'ifc-call-ring';
export function useRingInOneTab(on: boolean) {
  useEffect(() => {
    if (!on) return;
    if (!navigator.locks?.request) return startRing('ring');
    const gone = new AbortController();
    let done: () => void = () => undefined;
    const wait = setTimeout(() => {
      navigator.locks.request(LOCK, { signal: gone.signal }, () => new Promise<void>((resolve) => {
        if (gone.signal.aborted) { resolve(); return; }
        const stop = startRing('ring');
        done = () => { stop(); resolve(); };
      })).catch(() => undefined);
    }, soundReady() ? 0 : 800);
    return () => { clearTimeout(wait); gone.abort(); done(); };
  }, [on]);
}

/** What one tab tells the others about a ringing call. */
export type RingNews = { id: string; what: 'answered' | 'silenced' };
const CHANNEL = 'ifc-call-news';
export function tellTabs(news: RingNews) {
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage(news); c.close(); } catch { /* one tab only */ }
}
/**
 * Calls another tab has answered (or declined), and calls silenced anywhere. Forgotten once that call has stopped ringing, so
 * the same call can ring this member again later.
 */
export function useRingNews(ringingId: string | null, onAnswered: () => void) {
  const [news, setNews] = useState<{ answered: string[]; silenced: string[] }>({ answered: [], silenced: [] });
  const cb = useRef(onAnswered);
  useEffect(() => { cb.current = onAnswered; }, [onAnswered]);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel(CHANNEL);
    c.onmessage = (e: MessageEvent<RingNews>) => {
      const { id, what } = e.data ?? {};
      if (typeof id !== 'string' || (what !== 'answered' && what !== 'silenced')) return;
      setNews((n) => ({ ...n, [what]: [...n[what].slice(-9), id] }));
      if (what === 'answered') cb.current();
    };
    return () => c.close();
  }, []);
  useEffect(() => {
    const keep = (l: string[]) => (l.every((id) => id === ringingId) ? l : l.filter((id) => id === ringingId));
    setNews((n) => { const answered = keep(n.answered); const silenced = keep(n.silenced); return answered === n.answered && silenced === n.silenced ? n : { answered, silenced }; });
  }, [ringingId]);
  const silence = (id: string) => { setNews((n) => ({ ...n, silenced: [...n.silenced.slice(-9), id] })); tellTabs({ id, what: 'silenced' }); };
  return { ...news, silence };
}

/** While it rings, the tab's title takes turns with who is calling. The page's own title comes back afterwards. */
export function useTitleFlash(words: string) {
  useEffect(() => {
    let page = document.title;
    const turn = () => {
      if (document.title === words) document.title = page;
      else { page = document.title; document.title = words; }
    };
    turn();
    const i = setInterval(turn, 1_000);
    return () => { clearInterval(i); if (document.title === words) document.title = page; };
  }, [words]);
}
