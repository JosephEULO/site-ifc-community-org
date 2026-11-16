/**
 * Connections on the real backend. Row-level security and the functions in
 * supabase/migrations/20261117120000_connections_module.sql decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { adminStore } from '../api/adminStore';
import { still, type PictureJson } from '../api/supabaseApi';
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockConnections';
import { NO_CONNECTIONS, type ConnectionState, type ConnectionStates, type MyConnections } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });

// A declined request only reaches the person who asked, and reads to them as still waiting.
interface Row { id: string; requester_id: string; addressee_id: string; status: 'pending' | 'accepted' | 'declined' }
async function myRows(meId: string | undefined): Promise<Row[]> {
  if (!meId) return [];
  const { data } = await db().from('connections').select('id, requester_id, addressee_id, status');
  return (data ?? []) as Row[];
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
  const me = claimed.member?.id;
  if (!me) return 0;
  const { count } = await db().from('connections').select('id', { count: 'exact', head: true }).eq('addressee_id', me).eq('status', 'pending');
  return count ?? 0;
};

export const getMyConnections: typeof Mock.getMyConnections = async (claimed) => {
  if (!claimed.member) return NO_CONNECTIONS;
  const { data, error } = await db().rpc('my_connections');
  if (error || !data) return NO_CONNECTIONS;
  type Wire = { requestId: string; at: string; member: { id: string; handle: string; displayName: string; avatar: PictureJson | null; location?: string | null; isDemo?: boolean; roles?: string[] } };
  const raw = data as Record<keyof MyConnections, Wire[]>;
  const map = (list: Wire[] | undefined) => (list ?? []).map((e) => ({
    requestId: e.requestId, at: e.at,
    member: {
      id: e.member.id, handle: e.member.handle, displayName: e.member.displayName,
      avatar: still(e.member.avatar, e.member.displayName),
      ...(e.member.location ? { location: e.member.location } : {}),
      ...(e.member.isDemo ? { isDemo: true } : {}),
      roleIds: e.member.roles ?? [],
    },
  }));
  return { connections: map(raw.connections), received: map(raw.received), sent: map(raw.sent) };
};

async function call<T>(fn: string, args: Record<string, unknown>): Promise<WriteResult<T>> {
  const { data, error } = await db().rpc(fn, args);
  return error ? fail(error) : { ok: true, value: data as T };
}
export const sendConnectionRequest: typeof Mock.sendConnectionRequest = (_claimed, memberId) => call<ConnectionState>('send_connection_request', { member: memberId });
export const answerConnectionRequest: typeof Mock.answerConnectionRequest = (_claimed, requestId, accept) => call<ConnectionState>('answer_connection_request', { request: requestId, accept });
export const removeConnection: typeof Mock.removeConnection = (_claimed, memberId) => call<boolean>('remove_connection', { member: memberId });
