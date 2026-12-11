/** Who's online on Cloudflare: the Durable Object and the Worker's checks, with fake sockets only. */
import { describe, expect, it, vi } from 'vitest';
import { handlePresence, MEMBER_HEADER, memberFor, offeredToken, onlineIds, PresenceRoom, type PresenceSocket, type PresenceState } from '../src/presence';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.signature_part';

class FakeSocket implements PresenceSocket {
  sent: string[] = [];
  closed = false;
  private att: unknown = null;
  send(m: string) { this.sent.push(m); }
  close() { this.closed = true; }
  serializeAttachment(v: unknown) { this.att = v; }
  deserializeAttachment() { return this.att; }
  last() { return JSON.parse(this.sent.at(-1)!) as { type: string; ids: string[] }; }
}

function room() {
  const sockets: FakeSocket[] = [];
  const state: PresenceState = { acceptWebSocket: (ws) => { sockets.push(ws as FakeSocket); }, getWebSockets: () => sockets };
  vi.stubGlobal('WebSocketPair', class { 0 = new FakeSocket(); 1 = new FakeSocket(); });
  const r = new PresenceRoom(state);
  const join = async (member: string | null, protocols = 'ifc-presence') => {
    const headers: Record<string, string> = { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': protocols };
    if (member) headers[MEMBER_HEADER] = member;
    try { await r.fetch(new Request('https://do/presence', { headers })); } catch { /* Node can't build a 101 response; the socket has joined by then */ }
    return sockets.at(-1)!;
  };
  return { r, sockets, join };
}

describe('presence Durable Object', () => {
  it('lists only signed-in members with their switch on, once each', async () => {
    const { r, join } = room();
    const a1 = await join(A);
    const a2 = await join(A);
    const visitor = await join(null);
    expect(a1.last()).toEqual({ type: 'online', ids: [] });
    await r.webSocketMessage(a1, JSON.stringify({ type: 'show', on: true }));
    await r.webSocketMessage(a2, JSON.stringify({ type: 'show', on: true }));
    expect(visitor.last().ids).toEqual([A]);
    // A visitor can't put itself on the list.
    await r.webSocketMessage(visitor, JSON.stringify({ type: 'show', on: true }));
    expect(visitor.last().ids).toEqual([A]);
    const b = await join(B);
    expect(b.last().ids).toEqual([A]);
    await r.webSocketMessage(b, JSON.stringify({ type: 'show', on: true }));
    expect(a1.last().ids).toEqual([A, B]);
    // Switching off, or leaving, takes them off.
    await r.webSocketMessage(b, JSON.stringify({ type: 'show', on: false }));
    expect(a1.last().ids).toEqual([A]);
    await r.webSocketClose(a1);
    expect(visitor.last().ids).toEqual([A]); // the other tab is still here
  });

  it('ignores junk and answers pings', async () => {
    const { r, join } = room();
    const a = await join(A);
    const before = a.sent.length;
    await r.webSocketMessage(a, 'not json');
    await r.webSocketMessage(a, JSON.stringify({ type: 'show', on: 'yes' }));
    await r.webSocketMessage(a, 'x'.repeat(500));
    expect(a.sent.length).toBe(before);
    await r.webSocketMessage(a, 'ping');
    expect(a.sent.at(-1)).toBe('pong');
  });

  it('refuses anything that isn’t a WebSocket', async () => {
    const { r } = room();
    expect((await r.fetch(new Request('https://do/presence'))).status).toBe(426);
  });

  it('counts each member once and skips the socket that is leaving', () => {
    const s1 = new FakeSocket(); s1.serializeAttachment({ id: A, show: true });
    const s2 = new FakeSocket(); s2.serializeAttachment({ id: 'not-a-uuid', show: true });
    const s3 = new FakeSocket(); s3.serializeAttachment({ id: B, show: true });
    expect(onlineIds([s1, s2, s3])).toEqual([A, B]);
    expect(onlineIds([s1, s2, s3], s3)).toEqual([A]);
  });
});

describe('presence Worker checks', () => {
  const env = (presence = true) => {
    const seen: Request[] = [];
    return {
      seen,
      env: {
        SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', APP_ORIGIN: 'https://ifc-staging.pages.dev,http://localhost:5173',
        ...(presence ? { PRESENCE: { idFromName: (n: string) => n, get: () => ({ fetch: async (r: Request) => { seen.push(r); return new Response('ok'); } }) } } : {}),
      },
    };
  };
  const ws = (headers: Record<string, string>) => new Request('https://fn/presence', { headers: { Upgrade: 'websocket', Origin: 'https://ifc-staging.pages.dev', ...headers } });
  const auth = (id: string | null) => vi.fn(async () => (id ? Response.json({ id }) : new Response('', { status: 401 }))) as unknown as typeof fetch;

  it('reads the sign-in from the second subprotocol only', () => {
    expect(offeredToken(ws({ 'Sec-WebSocket-Protocol': `ifc-presence, ${JWT}` }))).toBe(JWT);
    expect(offeredToken(ws({ 'Sec-WebSocket-Protocol': `other, ${JWT}` }))).toBeNull();
    expect(offeredToken(ws({ 'Sec-WebSocket-Protocol': 'ifc-presence' }))).toBeNull();
  });

  it('tells the Object who it is only after Supabase Auth confirms the sign-in', async () => {
    const { env: e, seen } = env();
    await handlePresence(ws({ 'Sec-WebSocket-Protocol': `ifc-presence, ${JWT}` }), e, auth(A));
    expect(seen[0]!.headers.get(MEMBER_HEADER)).toBe(A);
    // A forged header is dropped; a bad sign-in joins as a visitor.
    await handlePresence(ws({ 'Sec-WebSocket-Protocol': `ifc-presence, ${JWT}`, [MEMBER_HEADER]: B }), e, auth(null));
    expect(seen[1]!.headers.get(MEMBER_HEADER)).toBeNull();
  });

  it('refuses other sites, plain requests and a Worker without the Object', async () => {
    const { env: e } = env();
    expect((await handlePresence(ws({ Origin: 'https://evil.example' }), e, auth(A))).status).toBe(403);
    expect((await handlePresence(new Request('https://fn/presence', { headers: { Origin: 'https://ifc-staging.pages.dev' } }), e, auth(A))).status).toBe(426);
    expect((await handlePresence(ws({}), env(false).env, auth(A))).status).toBe(503);
  });

  it('asks Supabase Auth with the anon key and the member’s token', async () => {
    const f = vi.fn(async () => Response.json({ id: A })) as unknown as typeof fetch;
    expect(await memberFor(JWT, { SUPABASE_URL: 'https://db.test/', SUPABASE_ANON_KEY: 'anon' }, f)).toBe(A);
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe('https://db.test/auth/v1/user');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${JWT}`);
    expect(await memberFor(null, { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' }, f)).toBeNull();
  });
});
