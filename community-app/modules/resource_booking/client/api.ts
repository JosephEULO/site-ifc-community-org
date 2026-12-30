/** Resource booking's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export const KINDS = ['studio', 'edit_suite', 'rehearsal_room', 'sound_booth', 'screening_room', 'gear_kit', 'other'] as const;
export type Kind = (typeof KINDS)[number];
export type ResourceStatus = 'active' | 'paused' | 'archived' | 'hidden';
export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';
export interface Person { handle: string | null; display_name: string }

export interface Resource {
  id: string; name: string; kind: Kind; area: string; capacity: number | null; description: string; house_rules: string;
  usually_available: string; min_notice_hours: number; max_hours: number; status: ResourceStatus; hidden_reason: string | null;
  created_at: string; updated_at: string; owner: Person; mine: boolean;
}
export interface Slot { starts_at: string; ends_at: string }
export interface Booking extends Slot {
  id: string; purpose: string; status: RequestStatus; decided_note: string; created_at: string; decided_at: string | null; mine: boolean; requester: Person;
}
export interface MyBooking extends Slot {
  id: string; resource: { id: string; name: string; kind: Kind; area: string }; purpose: string; status: RequestStatus; decided_note: string; owner: Person;
}
export interface ResourceList { resources: Resource[]; next: string | null; can_hide: boolean }
export interface ResourcePage { resource: Resource; taken: Slot[]; requests: Booking[]; can_hide: boolean }
export interface ResourceDraft {
  name: string; kind: Kind | ''; area: string; capacity: number | null; description: string; house_rules: string;
  usually_available: string; min_notice_hours: number; max_hours: number;
}
export interface Filters { q?: string; kind?: Kind | ''; mine?: boolean; cursor?: string | null }
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

const first = (e: { errors: string[] }) => e.errors[0] ?? 'That didn’t work. Try again.';
const at = (id: string) => `/m/resource-booking/resources/${encodeURIComponent(id)}`;
const query = (f: Filters) => {
  const p = new URLSearchParams();
  if (f.q?.trim()) p.set('q', f.q.trim());
  if (f.kind) p.set('kind', f.kind);
  if (f.mine) p.set('mine', '1');
  if (f.cursor) p.set('cursor', f.cursor);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const bookingApi = {
  async list(f: Filters = {}): Promise<ResourceList | null> {
    const r = await call<ResourceList>(`/m/resource-booking/resources${query(f)}`);
    return r.ok ? r.value : null;
  },
  async one(id: string): Promise<ResourcePage | null> {
    const r = await call<ResourcePage>(at(id));
    return r.ok ? r.value : null;
  },
  async add(d: ResourceDraft): Promise<Result<Resource>> {
    const r = await call<{ resource: Resource }>('/m/resource-booking/resources', { method: 'POST', body: d });
    return r.ok ? { ok: true, value: r.value.resource } : { ok: false, message: first(r.error) };
  },
  async edit(id: string, d: Partial<ResourceDraft> & { status?: 'active' | 'paused' }): Promise<Result<Resource>> {
    const r = await call<{ resource: Resource }>(at(id), { method: 'PUT', body: d });
    return r.ok ? { ok: true, value: r.value.resource } : { ok: false, message: first(r.error) };
  },
  async archive(id: string, archived: boolean): Promise<boolean> {
    return (await call(`${at(id)}/archive`, { method: 'POST', body: { archived } })).ok;
  },
  async hide(id: string, hidden: boolean, reason = ''): Promise<boolean> {
    return (await call(`${at(id)}/hide`, { method: 'POST', body: { hidden, reason } })).ok;
  },
  async book(id: string, startsAt: string, endsAt: string, purpose: string): Promise<Result<{ id: string }>> {
    const r = await call<{ id: string }>(`${at(id)}/requests`, { method: 'POST', body: { starts_at: startsAt, ends_at: endsAt, purpose } });
    return r.ok ? { ok: true, value: r.value } : { ok: false, message: first(r.error) };
  },
  async decide(requestId: string, action: 'accept' | 'decline' | 'cancel', note = ''): Promise<Result<{ status: RequestStatus }>> {
    const r = await call<{ status: RequestStatus }>(`/m/resource-booking/requests/${encodeURIComponent(requestId)}`, { method: 'PUT', body: { action, note } });
    return r.ok ? { ok: true, value: r.value } : { ok: false, message: first(r.error) };
  },
  async mine(): Promise<{ upcoming: MyBooking[]; past: MyBooking[] } | null> {
    const r = await call<{ upcoming: MyBooking[]; past: MyBooking[] }>('/m/resource-booking/requests/mine');
    return r.ok ? r.value : null;
  },
};
export type BookingApi = typeof bookingApi;

/** A day (YYYY-MM-DD) and a time (HH:MM) in the member's own time zone, as a UTC moment, or null. */
export function localToUtc(day: string, time: string): string | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d\d:\d\d$/.test(time)) return null;
  const d = new Date(`${day}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
