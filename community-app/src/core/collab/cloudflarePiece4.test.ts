/**
 * Piece 4 of the move to Cloudflare (App-Switch-Map.md): direct messages, blocking, the Lounge chat, chat reports and
 * who's online, against a stand-in data service. They send what the data service needs and shape its answers the same
 * way supabaseCollab.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareCollab';
import { setSessionToken } from '../api/cloudflareClient';
import { dataPresenceUrl, watchOnlineOnDataService } from '../community/cloudflarePresence';
import type { SocketLike } from '../community/presenceSocket';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const convRow = { conversation_id: 'c1', member: { id: 'p2', handle: 'benito', displayName: 'Ben Ito', avatar: null, isAi: false, aiTag: true, isDemo: false },
  last_body: 'Deal.', last_sender: 'p2', last_message_at: '2026-11-20T11:00:00.000Z', unread: 2, archived: false, can_reply: true };

describe('direct messages', () => {
  it('lists conversations, opens one and finds one by member', async () => {
    expect(await cf.listConversations(visitor)).toEqual([]);
    expect(calls).toHaveLength(0);
    script['GET /conversations'] = { body: [convRow] };
    script['GET /conversations/c1/messages'] = { body: [{ id: 'm1', sender_id: 'p2', body: 'Deal.', created_at: '2026-11-20T11:00:00.000Z' }] };
    const list = await cf.listConversations(me, true);
    expect(calls[0]!.url).toBe('/conversations?archived=1');
    expect(list[0]).toMatchObject({ id: 'c1', lastBody: 'Deal.', lastFromMe: false, unread: 2, canReply: true, member: { handle: 'benito', displayName: 'Ben Ito' } });
    expect(list[0]!.member.isAi).toBeUndefined();
    script['GET /conversations/unread-count'] = { body: 2 };
    const beforeCount = calls.length;
    expect(await cf.unreadMessageCount(me)).toBe(2);
    expect(calls.slice(beforeCount)).toEqual([{ url: '/conversations/unread-count', method: 'GET', body: undefined }]);
    expect(await cf.unreadMessageCount(visitor)).toBe(0);
    expect(calls).toHaveLength(beforeCount + 1);
    const open = await cf.getConversation(me, 'c1');
    expect(open!.messages).toEqual([{ id: 'm1', senderId: 'p2', body: 'Deal.', createdAt: '2026-11-20T11:00:00.000Z' }]);
    expect(await cf.getConversation(me, 'nope')).toBeNull();
    expect(await cf.conversationWith(me, 'p2')).toBe('c1');
  });

  it('sends, reads, archives and checks who can be messaged, passing refusals through', async () => {
    script['POST /messages/send'] = refusal("This member isn't taking messages from you.");
    expect(await cf.sendMessage(me, 'p3', 'hi')).toEqual({ ok: false, errors: ["This member isn't taking messages from you."] });
    expect(calls.at(-1)!.body).toEqual({ member: 'p3', body: 'hi' });
    script['POST /messages/send'] = { body: 'c9' };
    expect(await cf.sendMessage(me, 'p3', 'hi')).toEqual({ ok: true, value: 'c9' });
    script['POST /conversations/c1/read'] = { body: true };
    await cf.markConversationRead(me, 'c1');
    script['POST /conversations/c1/archive'] = { body: true };
    expect(await cf.archiveConversation(me, 'c1', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ archived: true });
    script['GET /messages/can/p2'] = { body: true };
    expect(await cf.canMessage(me, 'p2')).toBe(true);
    script['GET /messages/can/p2'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.canMessage(me, 'p2')).toBe(false);
  });

  it('lists who you blocked and blocks or unblocks', async () => {
    script['GET /blocks'] = { body: [{ id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null }] };
    expect((await cf.blockedMembers(me)).map((m) => m.handle)).toEqual(['benito']);
    script['POST /blocks'] = refusal("You can't block yourself.");
    expect(await cf.setBlocked(me, 'p1', true)).toEqual({ ok: false, errors: ["You can't block yourself."] });
    expect(calls.at(-1)!.body).toEqual({ member: 'p1', blocked: true });
  });
});

describe('the Lounge chat and chat reports', () => {
  it('reads the Lounge (leaving out hidden demo people), posts and hides', async () => {
    script['GET /lounge'] = { body: [
      { id: 'l1', body: 'Anyone shooting?', created_at: 'a', hidden_at: null, author: { id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null } },
      { id: 'l2', body: 'demo line', created_at: 'b', hidden_at: null, author: null },
      { id: 'l3', body: 'gone', created_at: 'c', hidden_at: 'd', author: { id: 'p3', handle: 'cy', display_name: 'Cy', avatar: null } },
    ] };
    const lines = await cf.listLounge(me);
    expect(lines.map((l) => [l.id, l.hidden])).toEqual([['l1', false], ['l3', true]]);
    script['POST /lounge'] = { body: 'l4' };
    expect(await cf.postLounge(me, 'Hello')).toEqual({ ok: true, value: 'l4' });
    script['POST /lounge/l1/hide'] = refusal('Only community moderators can hide Lounge messages.');
    expect(await cf.hideLounge(me, 'l1', true)).toEqual({ ok: false, errors: ['Only community moderators can hide Lounge messages.'] });
  });

  it('reports one message, reads the queue (empty for non-moderators) and resolves', async () => {
    script['POST /chat-reports'] = { body: 'r1' };
    expect(await cf.reportMessage(me, { loungeMessageId: 'l1', reason: 'spam' })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ lounge: 'l1', direct: null, reason: 'spam', note: '' });
    script['GET /chat-reports'] = refusal('Only community moderators can see chat reports.');
    expect(await cf.chatReportQueue(me)).toEqual([]);
    script['GET /chat-reports'] = { body: [{ loungeMessageId: 'l1', directMessageId: null, where: 'lounge', author: { id: 'p2', handle: 'benito', displayName: 'Ben Ito', avatar: null }, body: 'x', reports: [] }] };
    expect((await cf.chatReportQueue(me))[0]!.author?.handle).toBe('benito');
    script['POST /chat-reports/resolve'] = { body: 2 };
    expect(await cf.resolveChatReport(me, { loungeMessageId: 'l1', directMessageId: null }, 'hide')).toEqual({ ok: true, value: 2 });
    expect(calls.at(-1)!.body).toEqual({ lounge: 'l1', direct: null, action: 'hide' });
  });

  it('offers posting to members and not to visitors (casting, jobs and films moved in piece 6; the data service checks tiers)', () => {
    expect(Object.values(cf.postingAccess(me)).every((x) => x === true)).toBe(true);
    expect(Object.values(cf.postingAccess(visitor)).every((x) => x === false)).toBe(true);
  });
});

describe('who’s online on the data service', () => {
  it('connects to VITE_DATA_URL/presence with the session, and shows nobody when it can’t', () => {
    expect(dataPresenceUrl('https://api.test')).toBe('wss://api.test/presence');
    expect(dataPresenceUrl('')).toBe('');
    const opened: { url: string; protocols: string[] }[] = [];
    const sent: string[] = [];
    let socket: SocketLike | null = null;
    const seen: Set<string>[] = [];
    const stop = watchOnlineOnDataService({
      open: (url, protocols) => {
        opened.push({ url, protocols });
        socket = { readyState: 1, send: (d) => sent.push(d), close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
        return socket;
      },
      setTimer: () => 0, clearTimer: () => {},
    })('p1', true, (ids) => seen.push(ids));
    return new Promise<void>((resolve) => setTimeout(() => {
      expect(opened[0]).toEqual({ url: 'wss://api.test/presence', protocols: ['ifc-presence', 'A'.repeat(43)] });
      socket!.onopen!({});
      expect(sent).toEqual([JSON.stringify({ type: 'show', on: true })]);
      socket!.onmessage!({ data: JSON.stringify({ type: 'online', ids: ['p1', 'p2'] }) });
      expect([...seen.at(-1)!]).toEqual(['p1', 'p2']);
      stop();
      vi.stubEnv('VITE_DATA_URL', '');
      const none: Set<string>[] = [];
      watchOnlineOnDataService()('p1', true, (ids) => none.push(ids))();
      expect(none.map((s) => s.size)).toEqual([0]);
      resolve();
    }, 0));
  });
});
