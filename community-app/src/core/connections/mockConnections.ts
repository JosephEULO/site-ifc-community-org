/**
 * The preview's connections, following the database's rules (supabase/migrations/20261117120000_connections_module.sql
 * and supabase/tests/connections.test.ts). Saved in this browser only. Demo people accept at once.
 */
import { adminStore } from '../api/adminStore';
import { communityStore } from '../api/communityStore';
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import type { WriteResult } from '../profile/schema';
import type { Member, NotificationKind, Viewer } from '../types';
import { CONNECTION_LIMITS, type ConnectionEntry, type ConnectionState, type ConnectionStates, type MyConnections, NO_CONNECTIONS } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(msg: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [msg] });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
let seq = 0;
const newId = () => `conn-${Date.now().toString(36)}-${(++seq).toString(36)}`;

interface Row {
  id: string; requesterId: string; addresseeId: string; status: 'pending' | 'accepted' | 'declined' | 'withdrawn'; createdAt: string;
  respondedAt?: string; declinedAt?: string; lastNoticeAt?: string;
}
interface Send { requesterId: string; addresseeId: string; at: string }
interface State { rows: Row[]; sends: Send[] }
const DAY = 86_400_000;
const within = (iso: string | undefined, days: number) => Boolean(iso && Date.parse(iso) > Date.now() - days * DAY);

function sample(): State {
  const t = Date.now();
  const at = (hours: number) => new Date(t - hours * 3_600_000).toISOString();
  return {
    rows: [
      { id: 'conn-rosa-maya', requesterId: 'm-rosa', addresseeId: 'm-maya', status: 'pending', createdAt: at(5) },
      { id: 'conn-maya-theo', requesterId: 'm-maya', addresseeId: 'm-theo', status: 'accepted', createdAt: at(80), respondedAt: at(70) },
      { id: 'conn-rosa-joseph', requesterId: 'm-rosa', addresseeId: 'm-joseph', status: 'pending', createdAt: at(20) },
    ],
    sends: [],
  };
}
const KEY = 'ifc-demo-connections-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoConnections() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }
/** Demo Content's clean-up: connections with demo people go with them. */
export function forgetConnectionsWith(memberIds: string[]) {
  const gone = new Set(memberIds);
  set({ rows: state.rows.filter((r) => !gone.has(r.requesterId) && !gone.has(r.addresseeId)) });
  communityStore.removeNotifications((n) => Boolean(n.actorId && gone.has(n.actorId)));
}

const on = () => adminStore.isModuleOn('connections');
const other = (r: Row, me: string) => (r.requesterId === me ? r.addresseeId : r.requesterId);
// store.byId leaves out deleted people, and demo people while Demo Content is off.
const present = (id: string): Member | undefined => store.byId(id);
const pairOf = (a: string, b: string) => state.rows.find((r) => (r.requesterId === a && r.addresseeId === b) || (r.requesterId === b && r.addresseeId === a));
function mine(v: Viewer): Row[] {
  const me = v.member?.id;
  if (!me || !on()) return [];
  // A decline is quiet: only the person who asked still sees it, as waiting. Withdrawn requests show to no one.
  return state.rows.filter((r) => (r.requesterId === me || r.addresseeId === me) && present(other(r, me))
    && (r.status === 'pending' || r.status === 'accepted' || (r.status === 'declined' && r.requesterId === me)));
}
function notify(memberId: string, kind: NotificationKind, actorId: string, link: string) {
  if (memberId === actorId) return;
  communityStore.addNotification({ memberId, kind, actorId, link });
}
function forgetRequestNotice(to: string, from: string) {
  communityStore.removeNotifications((n) => n.memberId === to && n.kind === 'connection_request' && n.actorId === from);
}

export function connectionsOn(): boolean { return on(); }

/** Whether two members are connected (for Messages: connections count like a shared Space). */
export function areConnected(a: string, b: string): boolean {
  return on() && pairOf(a, b)?.status === 'accepted';
}

/** Everyone a member is connected with, pictures first and then newest (the blended banner); null while Connections is off. */
export function shownConnectionsOf(memberId: string): Member[] | null {
  if (!on()) return null;
  const face = (m: Member) => Number(Boolean(m.avatar.src) && m.showAvatar !== false);
  return state.rows.filter((r) => r.status === 'accepted' && (r.requesterId === memberId || r.addresseeId === memberId))
    .sort((a, b) => (b.respondedAt ?? b.createdAt).localeCompare(a.respondedAt ?? a.createdAt))
    .flatMap((r) => present(other(r, memberId)) ?? []).sort((a, b) => face(b) - face(a));
}

export function getConnectionStates(claimed: Viewer): Promise<ConnectionStates> {
  const v = trusted(claimed);
  const me = v.member?.id;
  const out: ConnectionStates = {};
  for (const r of mine(v)) {
    const state: ConnectionState = r.status === 'accepted' ? 'connected' : r.requesterId === me ? 'sent' : 'received';
    out[other(r, me!)] = { state, requestId: r.id };
  }
  return delay(out);
}

export function pendingConnectionCount(claimed: Viewer): Promise<number> {
  const v = trusted(claimed);
  return delay(mine(v).filter((r) => r.status === 'pending' && r.addresseeId === v.member?.id).length);
}

export function getMyConnections(claimed: Viewer): Promise<MyConnections> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return delay(NO_CONNECTIONS);
  const entry = (r: Row, at: string): ConnectionEntry => {
    const m = present(other(r, me))!;
    return {
      requestId: r.id, at,
      member: { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar, location: m.location, isDemo: m.isDemo, roleIds: [...m.roles].sort((a, b) => a.rank - b.rank).map((x) => x.roleId) },
    };
  };
  const rows = mine(v);
  const newest = (a: ConnectionEntry, b: ConnectionEntry) => b.at.localeCompare(a.at);
  return delay({
    connections: rows.filter((r) => r.status === 'accepted').map((r) => entry(r, r.respondedAt ?? r.createdAt)).sort(newest),
    received: rows.filter((r) => r.status === 'pending' && r.addresseeId === me).map((r) => entry(r, r.createdAt)).sort(newest),
    sent: rows.filter((r) => r.status !== 'accepted' && r.requesterId === me).map((r) => entry(r, r.createdAt)).sort(newest),
  });
}

export function sendConnectionRequest(claimed: Viewer, memberId: string): Promise<WriteResult<ConnectionState>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to connect with members.');
  if (!on()) return fail('Connections are switched off right now.');
  if (memberId === me) return fail('You can’t connect with yourself.');
  const target = present(memberId);
  if (!target) return fail('That member isn’t here.');
  if (target.isAi && !target.isDemo) return fail('Guides don’t take connection requests.');
  const existing = pairOf(me, memberId);
  if (existing) {
    if (existing.status === 'accepted') return ok('connected');
    if (existing.status === 'pending' && existing.requesterId === me) return ok('sent');
    if (existing.status === 'pending') {
      set({ rows: state.rows.map((r) => (r.id === existing.id ? { ...r, status: 'accepted', respondedAt: new Date().toISOString() } : r)) });
      notify(existing.requesterId, 'connection_accepted', me, '/connections');
      return ok('connected');
    }
    // Declined you less than 30 days ago: it still shows to you as waiting; nothing is sent.
    if (existing.requesterId === me && within(existing.declinedAt, 30)) {
      set({ rows: state.rows.map((r) => (r.id === existing.id ? { ...r, status: 'declined' } : r)) });
      return ok('sent');
    }
  }
  if (state.rows.filter((r) => r.requesterId === me && (r.status === 'pending' || r.status === 'declined')).length >= CONNECTION_LIMITS.pendingSent) return fail('You have 100 requests waiting. Withdraw some under Connections, Sent, before you send more.');
  const mySends = state.sends.filter((x) => x.requesterId === me);
  if (mySends.filter((x) => within(x.at, 1)).length >= CONNECTION_LIMITS.perDay) return fail('That’s a lot of requests for one day. Try again tomorrow.');
  if (mySends.filter((x) => x.addresseeId === memberId && within(x.at, 30)).length >= CONNECTION_LIMITS.perPersonPer30Days) return fail(`You’ve asked ${target.displayName} a few times lately. Try again in a few weeks.`);
  const now = new Date().toISOString();
  set({ sends: [...state.sends, { requesterId: me, addresseeId: memberId, at: now }] });
  if (target.isDemo) {
    const row: Row = { id: existing?.id ?? newId(), requesterId: me, addresseeId: memberId, status: 'accepted', createdAt: now, respondedAt: now };
    set({ rows: existing ? state.rows.map((r) => (r.id === existing.id ? row : r)) : [...state.rows, row] });
    notify(me, 'connection_accepted', memberId, '/connections');
    return ok('connected');
  }
  // One notice per person asking, per 30 days: a request withdrawn and sent again stays quiet.
  const quiet = Boolean(existing && existing.requesterId === me && within(existing.lastNoticeAt, 30));
  const row: Row = { id: existing?.id ?? newId(), requesterId: me, addresseeId: memberId, status: 'pending', createdAt: now, lastNoticeAt: quiet ? existing!.lastNoticeAt : now };
  set({ rows: existing ? state.rows.map((r) => (r.id === existing.id ? row : r)) : [...state.rows, row] });
  if (!quiet) notify(memberId, 'connection_request', me, '/connections/received');
  return ok('sent');
}

export function answerConnectionRequest(claimed: Viewer, requestId: string, accept: boolean): Promise<WriteResult<ConnectionState>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to answer requests.');
  if (!on()) return fail('Connections are switched off right now.');
  const r = mine(v).find((x) => x.id === requestId && x.addresseeId === me && x.status === 'pending');
  if (!r) return fail('That request isn’t waiting any more.');
  if (accept) {
    set({ rows: state.rows.map((x) => (x.id === r.id ? { ...x, status: 'accepted', respondedAt: new Date().toISOString() } : x)) });
    notify(r.requesterId, 'connection_accepted', me, '/connections');
    return ok('connected');
  }
  const now = new Date().toISOString();
  set({ rows: state.rows.map((x) => (x.id === r.id ? { ...x, status: 'declined', respondedAt: now, declinedAt: now } : x)) });
  forgetRequestNotice(me, r.requesterId);
  return ok('none');
}

export function removeConnection(claimed: Viewer, memberId: string): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to manage your connections.');
  const r = pairOf(me, memberId);
  if (!r) return ok(false);
  if (r.status === 'accepted') { set({ rows: state.rows.filter((x) => x.id !== r.id) }); return ok(true); }
  if (r.requesterId !== me || (r.status !== 'pending' && r.status !== 'declined')) return ok(false);
  // Kept on record (with any decline), so asking again soon sends no new notice.
  set({ rows: state.rows.map((x) => (x.id === r.id ? { ...x, status: 'withdrawn', respondedAt: new Date().toISOString() } : x)) });
  forgetRequestNotice(memberId, me);
  return ok(true);
}
