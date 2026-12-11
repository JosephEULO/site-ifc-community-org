/**
 * Who's online, on Cloudflare (Joey, 2026-11-17: "Move all three"). Replaces the app's one Supabase Realtime presence
 * channel ("online-now") with a Durable Object, behind the app's presence switch (VITE_PRESENCE_BACKEND); the
 * Supabase channel stays as the fallback, and the app falls back to it by itself if this can't be reached.
 *
 *   - One Durable Object ("online") holds every open page's WebSocket, using the hibernation API: while nobody joins,
 *     leaves or flips their switch, it sleeps and costs nothing. Pings are answered automatically without waking it.
 *   - The Worker checks the member's Supabase sign-in before the page reaches the Object, and tells it who they are.
 *     A visitor or a page without a sign-in can see the list but is never on it.
 *   - Members are listed only while "Show when I'm online" is on (the page says so with {"type":"show","on":true}), as
 *     with the Supabase channel. Everyone connected gets the list of member ids whenever it changes.
 * Free plan: SQLite-backed Durable Objects only (no storage is used here), 100,000 requests a day, and 13,000 GB-s a
 * day of awake time; past either, new connections fail and the app falls back to Supabase.
 */

/** The parts of the Durable Object runtime this uses. */
export interface PresenceSocket {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
  readyState?: number;
}
export interface PresenceState {
  acceptWebSocket(ws: PresenceSocket): void;
  getWebSockets(): PresenceSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
}

interface Attachment { id: string | null; show: boolean }

export const PRESENCE_PROTOCOL = 'ifc-presence';
/** Who the Worker says this is. Set only by the Worker, after it checked the sign-in; a client's copy is dropped. */
export const MEMBER_HEADER = 'X-Presence-Member';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_IDS = 5000;

const attachmentOf = (ws: PresenceSocket): Attachment => {
  const a = (ws.deserializeAttachment() ?? {}) as Partial<Attachment>;
  return { id: typeof a.id === 'string' && UUID.test(a.id) ? a.id : null, show: a.show === true };
};

/** Everyone who's here and has their switch on. */
export function onlineIds(sockets: PresenceSocket[], except?: PresenceSocket): string[] {
  const ids = new Set<string>();
  for (const ws of sockets) {
    if (ws === except) continue;
    const a = attachmentOf(ws);
    if (a.id && a.show) ids.add(a.id);
    if (ids.size >= MAX_IDS) break;
  }
  return [...ids].sort();
}

export class PresenceRoom {
  private last = '';

  constructor(private readonly state: PresenceState) {
    // Pings from open pages are answered here without waking the Object (no awake time, no billed work).
    const Pair = (globalThis as { WebSocketRequestResponsePair?: new (req: string, res: string) => unknown }).WebSocketRequestResponsePair;
    if (Pair && state.setWebSocketAutoResponse) state.setWebSocketAutoResponse(new Pair('ping', 'pong'));
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Use a WebSocket.', { status: 426 });
    const claimed = req.headers.get(MEMBER_HEADER) ?? '';
    const Pair = (globalThis as { WebSocketPair?: new () => Record<0 | 1, PresenceSocket> }).WebSocketPair;
    if (!Pair) return new Response('WebSockets aren’t available here.', { status: 500 });
    const pair = new Pair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: UUID.test(claimed) ? claimed : null, show: false } satisfies Attachment);
    server.send(JSON.stringify({ type: 'online', ids: onlineIds(this.state.getWebSockets()) }));
    // Name the subprotocol back only when the page offered it (a page that offered none must get none).
    const offered = (req.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim()).includes(PRESENCE_PROTOCOL);
    return new Response(null, { status: 101, webSocket: client, headers: offered ? { 'Sec-WebSocket-Protocol': PRESENCE_PROTOCOL } : {} } as ResponseInit);
  }

  async webSocketMessage(ws: PresenceSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > 200) return;
    if (message === 'ping') { ws.send('pong'); return; }
    let m: { type?: unknown; on?: unknown };
    try { m = JSON.parse(message) as typeof m; } catch { return; }
    if (m.type !== 'show' || typeof m.on !== 'boolean') return;
    const a = attachmentOf(ws);
    if (!a.id || a.show === m.on) return;
    ws.serializeAttachment({ ...a, show: m.on } satisfies Attachment);
    this.broadcast();
  }

  async webSocketClose(ws: PresenceSocket): Promise<void> {
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    this.broadcast(ws);
  }

  async webSocketError(ws: PresenceSocket): Promise<void> {
    this.broadcast(ws);
  }

  /** Sends the list to every open page when it changed. */
  private broadcast(leaving?: PresenceSocket) {
    const sockets = this.state.getWebSockets().filter((s) => s !== leaving);
    const message = JSON.stringify({ type: 'online', ids: onlineIds(sockets) });
    if (message === this.last) return;
    this.last = message;
    for (const s of sockets) {
      try { s.send(message); } catch { /* a page that just went away */ }
    }
  }
}

/** The Durable Object binding the Worker uses. */
export interface PresenceNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}

/** The sign-in a page offers: the second WebSocket subprotocol after ifc-presence (a browser can't send headers). */
export function offeredToken(req: Request): string | null {
  const protocols = (req.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (protocols[0] !== PRESENCE_PROTOCOL) return null;
  const token = protocols[1];
  return token && /^[A-Za-z0-9._-]{20,4096}$/.test(token) ? token : null;
}

/** The member a sign-in belongs to, asked of Supabase Auth; null for a visitor or a sign-in that doesn't check out. */
export async function memberFor(token: string | null, env: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string }, fetchFn: typeof fetch = fetch): Promise<string | null> {
  if (!token) return null;
  try {
    const res = await fetchFn(`${env.SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const user = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return typeof user?.id === 'string' && UUID.test(user.id) ? user.id : null;
  } catch {
    return null;
  }
}

/** The Worker's side: only pages from the app's own address, sign-in checked, then on to the one Object. */
export async function handlePresence(
  req: Request,
  env: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; APP_ORIGIN: string; PRESENCE?: PresenceNamespace },
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  if (!env.PRESENCE) return Response.json({ error: 'Presence isn’t set up on this Worker.' }, { status: 503 });
  if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'Use a WebSocket.' }, { status: 426 });
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.APP_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return Response.json({ error: 'Not allowed.' }, { status: 403 });
  const member = await memberFor(offeredToken(req), env, fetchFn);
  const headers = new Headers(req.headers);
  headers.delete(MEMBER_HEADER);
  if (member) headers.set(MEMBER_HEADER, member);
  const stub = env.PRESENCE.get(env.PRESENCE.idFromName('online'));
  return stub.fetch(new Request(req.url, { method: 'GET', headers }));
}
