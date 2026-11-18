/**
 * Who's online, on Cloudflare (Joey, 2026-11-17): the app's side of the presence Durable Object
 * (cloudflare/functions/src/presence.ts). Its own switch, like the other Cloudflare modules:
 *
 *   VITE_PRESENCE_BACKEND=supabase     (the default) the Supabase Realtime presence channel, as before.
 *   VITE_PRESENCE_BACKEND=cloudflare   the Durable Object, at VITE_PRESENCE_URL, or the functions Worker's /presence
 *                                      (from VITE_FUNCTIONS_URL) when that isn't set.
 *
 * If the Durable Object can't be reached (not deployed yet, the free plan's daily limit reached, a network that blocks
 * WebSockets), the page falls back to the Supabase channel by itself, so the green dots never just stop.
 */

export const PRESENCE_PROTOCOL = 'ifc-presence';

export interface PresenceConfig { backend: 'supabase' | 'cloudflare'; url: string }

const trim = (s: string | undefined) => (s ?? '').trim().replace(/\/+$/, '');

export function presenceConfig(env: Record<string, unknown> = import.meta.env): PresenceConfig {
  const str = (k: string) => (typeof env[k] === 'string' ? (env[k] as string) : undefined);
  const explicit = trim(str('VITE_PRESENCE_URL'));
  const functions = trim(str('VITE_FUNCTIONS_URL'));
  const http = explicit || (functions ? `${functions}/presence` : '');
  const url = http.replace(/^http(s?):\/\//, 'ws$1://');
  const backend = str('VITE_PRESENCE_BACKEND') === 'cloudflare' && /^wss?:\/\//.test(url) ? 'cloudflare' : 'supabase';
  return { backend, url };
}

export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface PresenceDeps {
  /** The member's current Supabase sign-in, or null for a visitor. */
  token: () => Promise<string | null>;
  open?: (url: string, protocols: string[]) => SocketLike;
  /** The Supabase channel, used when the Durable Object can't be reached. Returns how to stop it. */
  fallback: () => () => void;
  /** How long to wait for the first connection before falling back. */
  openTimeoutMs?: number;
  pingMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

/** Failed tries in a row before the page gives up on Cloudflare and uses the Supabase channel. */
export const MAX_FAILURES = 3;

/**
 * Joins the presence Durable Object and reports the list of online member ids as it changes. Announces this member
 * only when showOnline is on (and only a signed-in member can be listed: the Worker checks the sign-in).
 */
export function watchOnlineCloudflare(url: string, viewerId: string | null, showOnline: boolean, onChange: (ids: Set<string>) => void, deps: PresenceDeps): () => void {
  const open = deps.open ?? ((u, p) => new WebSocket(u, p) as unknown as SocketLike);
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let ws: SocketLike | null = null;
  let stopped = false;
  let failures = 0;
  let stopFallback: (() => void) | null = null;
  let ping: unknown = null;
  let retry: unknown = null;
  let openTimer: unknown = null;

  const useFallback = () => {
    if (stopped || stopFallback) return;
    ws?.close(1000, 'fallback');
    ws = null;
    stopFallback = deps.fallback();
  };

  const schedulePing = () => {
    ping = setTimer(() => {
      if (ws && ws.readyState === 1) ws.send('ping');
      if (!stopped) schedulePing();
    }, deps.pingMs ?? 45_000);
  };

  const connect = async () => {
    if (stopped || stopFallback) return;
    const token = viewerId ? await deps.token().catch(() => null) : null;
    if (stopped) return;
    let opened = false;
    let socket: SocketLike;
    try {
      socket = open(url, token ? [PRESENCE_PROTOCOL, token] : [PRESENCE_PROTOCOL]);
    } catch {
      useFallback();
      return;
    }
    ws = socket;
    openTimer = setTimer(() => { if (!opened) { failures = MAX_FAILURES; socket.close(4000, 'timeout'); useFallback(); } }, deps.openTimeoutMs ?? 6000);
    socket.onopen = () => {
      opened = true;
      failures = 0;
      clearTimer(openTimer);
      if (viewerId && showOnline) socket.send(JSON.stringify({ type: 'show', on: true }));
    };
    socket.onmessage = (ev) => {
      if (typeof ev.data !== 'string' || ev.data === 'pong') return;
      try {
        const m = JSON.parse(ev.data) as { type?: string; ids?: unknown };
        if (m.type === 'online' && Array.isArray(m.ids)) onChange(new Set(m.ids.filter((x): x is string => typeof x === 'string')));
      } catch { /* not for us */ }
    };
    socket.onerror = () => { /* the close that follows decides */ };
    socket.onclose = () => {
      clearTimer(openTimer);
      if (stopped || stopFallback || ws !== socket) return;
      ws = null;
      failures = opened ? 1 : failures + 1;
      if (failures >= MAX_FAILURES) { useFallback(); return; }
      // Come back after a short, growing wait (a deploy or a network blip).
      retry = setTimer(() => { void connect(); }, Math.min(30_000, 1000 * 2 ** failures));
    };
  };

  schedulePing();
  void connect();
  return () => {
    stopped = true;
    clearTimer(ping);
    clearTimer(retry);
    clearTimer(openTimer);
    ws?.close(1000, 'bye');
    ws = null;
    stopFallback?.();
  };
}
