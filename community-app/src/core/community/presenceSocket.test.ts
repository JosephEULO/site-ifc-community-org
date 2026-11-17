/** Who's online on Cloudflare, the app's side: the switch, the connection and the fallback to Supabase. */
import { describe, expect, it, vi } from 'vitest';
import { MAX_FAILURES, presenceConfig, watchOnlineCloudflare, type SocketLike } from './presenceSocket';

class FakeWs implements SocketLike {
  static all: FakeWs[] = [];
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(public url: string, public protocols: string[]) { FakeWs.all.push(this); }
  send(d: string) { this.sent.push(d); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.({}); }
  drop() { this.readyState = 3; this.onclose?.({}); }
}

function setup(over: { viewer?: string | null; show?: boolean } = {}) {
  FakeWs.all = [];
  const timers: { fn: () => void; ms: number; id: number; cleared?: boolean }[] = [];
  let n = 0;
  const onChange = vi.fn();
  const fallbackStop = vi.fn();
  const fallback = vi.fn(() => fallbackStop);
  const stop = watchOnlineCloudflare('wss://fn.test/presence', over.viewer === undefined ? 'me' : over.viewer, over.show ?? true, onChange, {
    token: async () => 'jwt.token.value',
    open: (u, p) => new FakeWs(u, p),
    fallback,
    setTimer: (fn, ms) => { const t = { fn, ms, id: ++n }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) (t as { cleared?: boolean }).cleared = true; },
  });
  const fire = (ms: number) => { for (const t of timers.filter((x) => x.ms === ms && !x.cleared)) { t.cleared = true; t.fn(); } };
  return { stop, onChange, fallback, fallbackStop, timers, fire };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('presence switch', () => {
  it('uses Cloudflare only when switched on with an address', () => {
    expect(presenceConfig({})).toEqual({ backend: 'supabase', url: '' });
    expect(presenceConfig({ VITE_PRESENCE_BACKEND: 'cloudflare' }).backend).toBe('supabase');
    expect(presenceConfig({ VITE_PRESENCE_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: 'https://ifc-functions-staging.x.workers.dev/' }))
      .toEqual({ backend: 'cloudflare', url: 'wss://ifc-functions-staging.x.workers.dev/presence' });
    expect(presenceConfig({ VITE_PRESENCE_BACKEND: 'cloudflare', VITE_PRESENCE_URL: 'https://p.example/room', VITE_FUNCTIONS_URL: 'https://f' }).url).toBe('wss://p.example/room');
  });
});

describe('watchOnlineCloudflare', () => {
  it('signs in through the subprotocol, announces itself and reports the list', async () => {
    const { onChange, stop } = setup();
    await flush();
    const ws = FakeWs.all[0]!;
    expect(ws.protocols).toEqual(['ifc-presence', 'jwt.token.value']);
    ws.open();
    expect(ws.sent).toEqual([JSON.stringify({ type: 'show', on: true })]);
    ws.onmessage?.({ data: JSON.stringify({ type: 'online', ids: ['a', 'b', 3] }) });
    expect(onChange).toHaveBeenLastCalledWith(new Set(['a', 'b']));
    stop();
    expect(ws.closed).toBe(true);
  });

  it('stays off the list when the switch is off, and a visitor sends no sign-in', async () => {
    setup({ show: false });
    await flush();
    FakeWs.all[0]!.open();
    expect(FakeWs.all[0]!.sent).toEqual([]);
    setup({ viewer: null });
    await flush();
    expect(FakeWs.all[0]!.protocols).toEqual(['ifc-presence']);
  });

  it('reconnects after a drop, and falls back to Supabase after repeated failures', async () => {
    const { fallback, fire, stop, fallbackStop } = setup();
    await flush();
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.drop();
    expect(fallback).not.toHaveBeenCalled();
    fire(2000);
    await flush();
    for (let i = 1; i < MAX_FAILURES; i++) {
      FakeWs.all[i]!.drop();
      if (i < MAX_FAILURES - 1) { fire(Math.min(30_000, 1000 * 2 ** (i + 1))); await flush(); }
    }
    expect(fallback).toHaveBeenCalledTimes(1);
    stop();
    expect(fallbackStop).toHaveBeenCalled();
  });

  it('falls back when the first connection doesn’t open in time', async () => {
    const { fallback, fire } = setup();
    await flush();
    fire(6000);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(FakeWs.all[0]!.closed).toBe(true);
  });

  it('pings so the connection stays open, without waking anything', async () => {
    const { fire } = setup();
    await flush();
    FakeWs.all[0]!.open();
    fire(45_000);
    expect(FakeWs.all[0]!.sent.at(-1)).toBe('ping');
  });
});
