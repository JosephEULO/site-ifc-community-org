/** table_reads's calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export interface Person { id: string; handle: string; display_name: string }
export interface ListItem {
  id: string; title: string; starts_at: string; online: boolean; location: string; script_title: string;
  host_name: string; host_handle: string; roles: number; seats: number; filled: number; open: number;
}
export interface MyEvent { id: string; title: string; starts_at: string }
export interface Role {
  id: string; name: string; about: string; seats: number; readers: Person[];
  mine: 'asked' | 'confirmed' | 'declined' | null; asks?: (Person & { note: string })[];
}
export interface EventInfo { id: string; title: string; starts_at: string; ends_at: string | null; location: string; online: boolean; status: string }
export interface Detail {
  event: EventInfo;
  read: null | { script_title: string; about: string; host: Person | null; sides: string | null; sides_link: string | null; sides_shared: boolean };
  roles?: Role[];
  can_edit: boolean;
  reading?: boolean;
}
export interface RoleDraft { id?: string; name: string; about: string; seats: number }
export interface Draft { script_title: string; about: string; sides: string; sides_link: string; roles: RoleDraft[] }
export type Result = { ok: true; detail: Detail } | { ok: false; errors: string[] };

export interface TableReadsApi {
  list(): Promise<{ reads: ListItem[]; my_events: MyEvent[] } | null>;
  one(eventId: string): Promise<Detail | null>;
  save(eventId: string, draft: Draft): Promise<Result>;
  remove(eventId: string): Promise<boolean>;
  signup(eventId: string, roleId: string, body: { note?: string; withdraw?: boolean }): Promise<Result>;
  decide(eventId: string, roleId: string, memberId: string, decision: 'confirm' | 'decline' | 'reset'): Promise<Result>;
}

const BASE = '/m/table-reads';
const enc = encodeURIComponent;
const result = (r: Awaited<ReturnType<typeof call<Detail>>>): Result => (r.ok ? { ok: true, detail: r.value } : { ok: false, errors: r.error.errors });

export const tableReadsApi: TableReadsApi = {
  async list() {
    const r = await call<{ reads: ListItem[]; my_events: MyEvent[] }>(BASE);
    return r.ok ? r.value : null;
  },
  async one(eventId) {
    const r = await call<Detail>(`${BASE}/${enc(eventId)}`);
    return r.ok ? r.value : null;
  },
  async save(eventId, draft) {
    return result(await call<Detail>(`${BASE}/${enc(eventId)}`, { method: 'PUT', body: draft }));
  },
  async remove(eventId) {
    return (await call<{ ok: boolean }>(`${BASE}/${enc(eventId)}`, { method: 'DELETE' })).ok;
  },
  async signup(eventId, roleId, body) {
    return result(await call<Detail>(`${BASE}/${enc(eventId)}/roles/${enc(roleId)}/signup`, { body }));
  },
  async decide(eventId, roleId, memberId, decision) {
    return result(await call<Detail>(`${BASE}/${enc(eventId)}/roles/${enc(roleId)}/confirm`, { body: { member: memberId, decision } }));
  },
};
