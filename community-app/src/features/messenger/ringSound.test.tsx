import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RING_MS } from '@/core/messenger';
import { resetSound, startRing, unlockSoundOnFirstUse, useRing, useRingInOneTab, useTitleFlash } from './ringSound';
import { ringSamples, ROUND_SECONDS } from './ringTones';

const sources: { playing: boolean; loop: boolean; length: number }[] = [];
let state = 'running';
let broken = false;
class FakeContext {
  sampleRate = 8000; destination = {}; resumed = 0;
  constructor() { if (broken) throw new Error('no sound here'); }
  get state() { return state; }
  resume() { this.resumed++; return state === 'blocked' ? Promise.reject(new Error('not allowed')) : Promise.resolve(); }
  createBuffer(_c: number, length: number) { return { length, copyToChannel() {} }; }
  createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
  createBufferSource() {
    const s = { playing: false, loop: false, length: 0, buffer: null as null | { length: number }, connect() {}, disconnect() {}, start() { s.playing = true; s.length = s.buffer!.length; }, stop() { s.playing = false; } };
    sources.push(s);
    return s;
  }
}
const playing = () => sources.filter((s) => s.playing);
const vibrate = vi.fn(() => true);

describe('the ring (MSG-004)', () => {
  beforeEach(() => { sources.length = 0; state = 'running'; broken = false; vibrate.mockClear(); vi.useFakeTimers(); vi.stubGlobal('AudioContext', FakeContext); Object.assign(navigator, { vibrate }); });
  afterEach(() => { resetSound(); vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'locks'); Reflect.deleteProperty(navigator, 'audioSession'); });

  it('both tones are quiet at each end of a round, never clip, and are different', () => {
    for (const kind of ['ring', 'ringback'] as const) {
      const s = ringSamples(kind, 8000);
      expect(s.length).toBe(Math.round(ROUND_SECONDS[kind] * 8000));
      const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak).toBeGreaterThan(0.08); expect(peak).toBeLessThan(0.9);
      expect(Math.abs(s[0]!)).toBeLessThan(0.01); expect(Math.abs(s[s.length - 1]!)).toBeLessThan(0.01);
    }
    expect(ringSamples('ring', 8000).length).not.toBe(ringSamples('ringback', 8000).length);
  });

  it('repeats until stopped, vibrates only for the person called, and never two at once', () => {
    const stop = startRing('ring');
    expect(playing()).toHaveLength(1); expect(playing()[0]!.loop).toBe(true);
    vi.advanceTimersByTime(4100);
    expect(vibrate).toHaveBeenCalledTimes(3);
    const stopBack = startRing('ringback');
    expect(playing()).toHaveLength(1); expect(sources[0]!.playing).toBe(false);
    expect(vibrate).toHaveBeenLastCalledWith(0);
    vibrate.mockClear(); vi.advanceTimersByTime(5000);
    expect(vibrate).not.toHaveBeenCalled();
    stop();
    expect(playing()).toHaveLength(1);
    stopBack(); stopBack();
    expect(playing()).toHaveLength(0);
  });

  it('stops by itself when a ring would have ended', () => {
    startRing('ring');
    vi.advanceTimersByTime(RING_MS - 1); expect(playing()).toHaveLength(1);
    vi.advanceTimersByTime(1); expect(playing()).toHaveLength(0);
  });

  it('no sound allowed, or no sound at all: nothing throws', async () => {
    state = 'blocked';
    startRing('ring')();
    resetSound(); broken = true;
    startRing('ring')();
    resetSound(); vi.stubGlobal('AudioContext', undefined);
    startRing('ringback')();
    await vi.runAllTimersAsync();
  });

  it('gets ready on the first click or tap, then stops listening', () => {
    state = 'suspended';
    const made = vi.fn();
    vi.stubGlobal('AudioContext', class extends FakeContext { constructor() { super(); made(); } });
    const off = unlockSoundOnFirstUse();
    expect(made).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerup'));
    expect(made).toHaveBeenCalledTimes(1);
    off();
  });

  it('on an iPhone the ring is "ambient" (the silent switch mutes it) and the setting is put back', () => {
    const s = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { value: s, configurable: true });
    const stop = startRing('ring');
    expect(s.type).toBe('ambient');
    stop();
    expect(s.type).toBe('auto');
  });

  it('the hook stops on change and on unmount', () => {
    function Caller({ on }: { on: boolean }) { useRing('ringback', on); return null; }
    const r = render(<Caller on />);
    expect(playing()).toHaveLength(1);
    r.rerender(<Caller on={false} />); expect(playing()).toHaveLength(0);
    r.rerender(<Caller on />); expect(playing()).toHaveLength(1);
    r.unmount(); expect(playing()).toHaveLength(0);
  });

  it('several tabs: one rings, and the next takes over when it stops', async () => {
    // The browser's lock, as two tabs see it: one holder, the rest wait their turn.
    const queue: (() => Promise<void>)[] = []; let held = false;
    const next = async () => { if (held) return; const job = queue.shift(); if (!job) return; held = true; await job(); held = false; void next(); };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_n: string, _o: unknown, cb: () => Promise<void>) => { queue.push(cb); void next(); return Promise.resolve(); } } });
    function Tab({ on }: { on: boolean }) { useRingInOneTab(on); return null; }
    const a = render(<Tab on />); const b = render(<Tab on />);
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(sources).toHaveLength(1); expect(playing()).toHaveLength(1);
    a.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(sources).toHaveLength(2); expect(playing()).toHaveLength(1);
    b.unmount();
    expect(playing()).toHaveLength(0);
  });

  it('the tab title takes turns with the caller\'s name, and the page\'s title comes back', () => {
    document.title = 'Members';
    function Flash() { useTitleFlash('Theo Marsh is calling'); return null; }
    const r = render(<Flash />);
    expect(document.title).toBe('Theo Marsh is calling');
    vi.advanceTimersByTime(1000); expect(document.title).toBe('Members');
    document.title = 'Rooms';
    vi.advanceTimersByTime(1000); expect(document.title).toBe('Theo Marsh is calling');
    r.unmount(); expect(document.title).toBe('Rooms');
  });
});
