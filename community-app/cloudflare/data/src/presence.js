// Who's online, on the data service: piece 4 of moving the app to Cloudflare. The same Durable Object as the functions
// Worker's (community-app/cloudflare/functions/src/presence.ts), with one change: the sign-in it checks is the data
// service's own session (the D1 sessions table), not a Supabase sign-in.
//
//   - One Durable Object ("online") holds every open page's WebSocket, using the hibernation API: while nobody joins,
//     leaves or flips their switch, it sleeps and costs nothing. Pings are answered without waking it.
//   - The Worker checks the session before the page reaches the Object, and tells it who the member is. A visitor or
//     a page without a session can see the list but is never on it.
//   - The saved setting decides (FOUNDER-001): with it off, none of the member's open pages lists them, on any device, and
//     a change saved on one device reaches the pages open on the others (tellPresence).
//   - Members are listed only while "Show when I'm online" is on (the page sends {"type":"show","on":true}).
// Free plan: SQLite-backed Durable Objects only (no storage is used here), 100,000 requests a day and 13,000 GB-s a
// day of awake time; past either, new connections fail and the app falls back by itself (presenceSocket.ts).
import { isAllowedOrigin } from './origins.js';
import { sha256Hex, sessionHardEnd } from './actor.js';

export const PRESENCE_PROTOCOL = 'ifc-presence';
/** Who the Worker says this is. Set only by the Worker, after it checked the session; a client's copy is dropped. */
export const MEMBER_HEADER = 'X-Presence-Member';
/** Set by the Worker when the member's saved setting is off: this page is theirs, and is not to be listed. */
const HIDDEN_HEADER = 'X-Presence-Hidden';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_IDS = 5000;

const attachmentOf = (ws) => {
  const a = ws.deserializeAttachment() ?? {};
  return { id: typeof a.id === 'string' && UUID.test(a.id) ? a.id : null, show: a.show === true, hidden: a.hidden === true };
};

/** Everyone who's here and has their switch on. */
export function onlineIds(sockets, except) {
  const ids = new Set();
  for (const ws of sockets) {
    if (ws === except) continue;
    const a = attachmentOf(ws);
    if (a.id && a.show && !a.hidden) ids.add(a.id);
    if (ids.size >= MAX_IDS) break;
  }
  return [...ids].sort();
}

export class PresenceRoom {
  constructor(state) {
    this.state = state;
    this.last = '';
    if (globalThis.WebSocketRequestResponsePair && state.setWebSocketAutoResponse) {
      state.setWebSocketAutoResponse(new globalThis.WebSocketRequestResponsePair('ping', 'pong'));
    }
  }

  async fetch(req) {
    // From this Worker only: handlePresence passes nothing on but GET.
    if (req.method === 'POST' && new URL(req.url).pathname === '/here') return Response.json(this.here());
    if (req.method === 'POST') return this.setHidden(await req.json());
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Use a WebSocket.', { status: 426 });
    const claimed = req.headers.get(MEMBER_HEADER) ?? '';
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: UUID.test(claimed) ? claimed : null, show: false, hidden: req.headers.get(HIDDEN_HEADER) === '1' });
    server.send(JSON.stringify({ type: 'online', ids: onlineIds(this.state.getWebSockets()) }));
    // Name the subprotocol back only when the page offered it (a page that offered none must get none).
    const offered = (req.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim()).includes(PRESENCE_PROTOCOL);
    return new Response(null, { status: 101, webSocket: client, headers: offered ? { 'Sec-WebSocket-Protocol': PRESENCE_PROTOCOL } : {} });
  }

  /** Everyone with a page open, whether or not they show it. For the Worker's own use (openPages): never sent to a page. */
  here() {
    return [...new Set(this.state.getWebSockets().map((ws) => attachmentOf(ws).id).filter(Boolean))];
  }

  /** The member saved "Show when I'm online": every page they have open follows, whatever that page last said. */
  setHidden({ id, hidden }) {
    for (const ws of this.state.getWebSockets()) {
      const a = attachmentOf(ws);
      if (a.id === id && a.hidden !== hidden) ws.serializeAttachment({ ...a, hidden });
    }
    this.broadcast();
    return new Response(null, { status: 204 });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 200) return;
    if (message === 'ping') { ws.send('pong'); return; }
    let m;
    try { m = JSON.parse(message); } catch { return; }
    if (m?.type !== 'show' || typeof m.on !== 'boolean') return;
    const a = attachmentOf(ws);
    if (!a.id || a.show === m.on) return;
    ws.serializeAttachment({ ...a, show: m.on });
    this.broadcast();
  }

  async webSocketClose(ws) {
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    this.broadcast(ws);
  }

  async webSocketError(ws) {
    this.broadcast(ws);
  }

  /** Sends the list to every open page when it changed. */
  broadcast(leaving) {
    const sockets = this.state.getWebSockets().filter((s) => s !== leaving);
    const message = JSON.stringify({ type: 'online', ids: onlineIds(sockets) });
    if (message === this.last) return;
    this.last = message;
    for (const s of sockets) {
      try { s.send(message); } catch { /* a page that just went away */ }
    }
  }
}

/** The session a page offers: the second WebSocket subprotocol after ifc-presence (a browser can't send headers). */
export function offeredToken(req) {
  const protocols = (req.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (protocols[0] !== PRESENCE_PROTOCOL) return null;
  const token = protocols[1];
  return token && /^[A-Za-z0-9_\-.]{32,512}$/.test(token) ? token : null;
}

/** The member a data service session belongs to; null for a visitor or a session that has ended. */
export async function memberFor(env, token) {
  if (!token) return null;
  const row = await env.DB.prepare(`select s.profile_id, s.created_at from sessions s join profiles p on p.id = s.profile_id
    where s.token_hash = ?1 and s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') and p.deleted_at is null and p.is_ai = 0 and p.is_demo = 0`).bind(await sha256Hex(token)).first();
  // Audit M3: a session older than SESSION_MAX_DAYS is over here too.
  if (!row || sessionHardEnd(env, row.created_at) <= new Date().toISOString()) return null;
  return row.profile_id;
}

/** "Show when I'm online" as saved on the account. Off: the member can see the list and is never on it, whatever the page sends. */
export async function showsOnline(env, memberId) {
  const row = await env.DB.prepare('select show_online from account_settings where profile_id = ?1').bind(memberId).first();
  return (row?.show_online ?? 1) === 1;
}

const room = (env) => env.PRESENCE.get(env.PRESENCE.idFromName('online'));

/** After "Show when I'm online" is saved. The setting is already stored, so a failure here never fails the save. */
export async function tellPresence(env, memberId, showOnline) {
  if (!env.PRESENCE) return;
  try {
    await room(env).fetch(new Request('https://presence/hidden', { method: 'POST', body: JSON.stringify({ id: memberId, hidden: !showOnline }) }));
  } catch (e) { console.error('presence: the saved setting did not reach the open pages', e?.message); }
}

/**
 * The members with the site open right now, for deciding whether to email them (noticeEmails.js). Never leaves this Worker:
 * it includes those who chose not to show it. Empty when presence isn't set up or doesn't answer.
 */
export async function openPages(env) {
  if (!env.PRESENCE) return new Set();
  try {
    const res = await room(env).fetch(new Request('https://presence/here', { method: 'POST' }));
    return new Set(res.ok ? await res.json() : []);
  } catch (e) { console.error('presence: could not ask who is here', e?.message); return new Set(); }
}

/** GET /presence: only pages from the app's own addresses, session checked, then on to the one Object. */
export async function handlePresence(req, env) {
  if (!env.PRESENCE) return Response.json({ error: 'presence_not_set_up' }, { status: 503 });
  if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'use_websocket' }, { status: 426 });
  const origin = req.headers.get('Origin') ?? '';
  if (!(await isAllowedOrigin(env, origin))) return Response.json({ error: 'forbidden' }, { status: 403 });
  const member = await memberFor(env, offeredToken(req));
  const headers = new Headers(req.headers);
  headers.delete(MEMBER_HEADER);
  headers.delete(HIDDEN_HEADER);
  if (member) {
    headers.set(MEMBER_HEADER, member);
    if (!(await showsOnline(env, member))) headers.set(HIDDEN_HEADER, '1');
  }
  return room(env).fetch(new Request(req.url, { method: 'GET', headers }));
}
