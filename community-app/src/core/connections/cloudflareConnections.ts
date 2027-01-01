/**
 * Connections on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service ports
 * 20261117120000_connections_module.sql one for one (data-worker/src/modules/people.js), with the same read rule on the
 * connections table, and answers in the shapes Supabase did, so these shape rows exactly as ./supabaseConnections.ts.
 * Whether the module is on still comes from adminStore, as on Supabase; the data service also answers GET /connections/on.
 */
import { adminStore } from '../api/adminStore';
import { still, type PictureJson } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockConnections';
import { NO_CONNECTIONS, type ConnectionState, type ConnectionStates, type MyConnections } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });

// A declined request only reaches the person who asked, and reads to them as still waiting.
interface Row { id: string; requester_id: string; addressee_id: string; status: 'pending' | 'accepted' | 'declined' }
async function myRows(meId: string | undefined): Promise<Row[]> {
  if (!meId) return [];
  const r = await call<Row[]>('/connections');
  return r.ok ? r.value ?? [] : [];
}

export const connectionsOn: typeof Mock.connectionsOn = () => adminStore.isModuleOn('connections');

export const getConnectionStates: typeof Mock.getConnectionStates = async (claimed) => {
  const me = claimed.member?.id;
  const out: ConnectionStates = {};
  for (const r of await myRows(me)) {
    const other = r.requester_id === me ? r.addressee_id : r.requester_id;
    out[other] = { state: r.status === 'accepted' ? 'connected' : r.requester_id === me ? 'sent' : 'received', requestId: r.id };
  }
  return out;
};

export const pendingConnectionCount: typeof Mock.pendingConnectionCount = async (claimed) => {
  if (!claimed.member?.id) return 0;
  const r = await call<{ count: number }>('/connections/pending-count');
  return r.ok ? r.value?.count ?? 0 : 0;
};

type Wire = { requestId: string; at: string; member: { id: string; handle: string; displayName: string; avatar: PictureJson | null; location?: string | null; isAi?: boolean; aiTag?: boolean; isDemo?: boolean; roles?: string[] } };
const toEntries = (list: Wire[] | undefined) => (list ?? []).map((e) => ({
  requestId: e.requestId, at: e.at,
  member: {
    id: e.member.id, handle: e.member.handle, displayName: e.member.displayName,
    avatar: still(e.member.avatar, e.member.displayName),
    ...(e.member.location ? { location: e.member.location } : {}),
    ...(e.member.isAi ? { isAi: true, ...(e.member.aiTag === false ? { aiTagOff: true } : {}) } : {}),
    ...(e.member.isDemo ? { isDemo: true } : {}),
    roleIds: e.member.roles ?? [],
  },
}));

export const getMyConnections: typeof Mock.getMyConnections = async (claimed) => {
  if (!claimed.member) return NO_CONNECTIONS;
  const r = await call<Record<keyof MyConnections, Wire[]> | null>('/connections/mine');
  if (!r.ok || !r.value) return NO_CONNECTIONS;
  return { connections: toEntries(r.value.connections), received: toEntries(r.value.received), sent: toEntries(r.value.sent) };
};

async function send<T>(path: string, body: Record<string, unknown>): Promise<WriteResult<T>> {
  const r = await call<T>(path, { body });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
}
export const sendConnectionRequest: typeof Mock.sendConnectionRequest = (_claimed, memberId) => send<ConnectionState>('/connections/request', { member: memberId });
export const answerConnectionRequest: typeof Mock.answerConnectionRequest = (_claimed, requestId, accept) => send<ConnectionState>('/connections/answer', { request: requestId, accept });
export const removeConnection: typeof Mock.removeConnection = (_claimed, memberId) => send<boolean>('/connections/remove', { member: memberId });
