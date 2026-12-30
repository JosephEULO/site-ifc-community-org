/** Gear exchange's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export const CATEGORIES = ['camera', 'lens', 'lighting', 'grip', 'audio', 'monitor', 'power', 'storage', 'costume_props', 'other'] as const;
export const OFFERS = ['lend', 'give', 'swap'] as const;
export const CONDITIONS = ['like_new', 'good', 'worn'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Offer = (typeof OFFERS)[number];
export type Condition = (typeof CONDITIONS)[number];
export type ItemStatus = 'available' | 'lent' | 'given' | 'archived' | 'hidden';
export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'returned';
export interface Person { handle: string | null; display_name: string }

export interface Item {
  id: string; title: string; category: Category; offer: Offer; condition: Condition; area: string; description: string;
  swap_wanted: string; status: ItemStatus; lent_until: string | null; hidden_reason: string | null; created_at: string;
  updated_at: string; owner: Person; mine: boolean;
}
export interface GearRequest {
  id: string; message: string; wanted_from: string | null; wanted_to: string | null; status: RequestStatus; created_at: string;
  decided_at: string | null; mine: boolean; requester: Person;
}
export interface SentRequest {
  id: string; item: { id: string; title: string; offer: Offer }; message: string; wanted_from: string | null; wanted_to: string | null;
  status: RequestStatus; created_at: string; decided_at: string | null; owner: Person;
}
export interface ItemList { items: Item[]; next: string | null; can_hide: boolean }
export interface ItemPage { item: Item; requests: GearRequest[]; can_hide: boolean }
export interface ItemDraft {
  title: string; category: Category | ''; offer: Offer | ''; condition: Condition | ''; area: string; description: string; swap_wanted: string;
}
export interface Filters { q?: string; category?: Category | ''; offer?: Offer | ''; mine?: boolean; cursor?: string | null }
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };
export type Action = 'accept' | 'decline' | 'returned' | 'cancel';

const first = (e: { errors: string[] }) => e.errors[0] ?? 'That didn’t work. Try again.';
const at = (id: string) => `/m/gear-exchange/items/${encodeURIComponent(id)}`;
const query = (f: Filters) => {
  const p = new URLSearchParams();
  if (f.q?.trim()) p.set('q', f.q.trim());
  if (f.category) p.set('category', f.category);
  if (f.offer) p.set('offer', f.offer);
  if (f.mine) p.set('mine', '1');
  if (f.cursor) p.set('cursor', f.cursor);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const gearApi = {
  async list(f: Filters = {}): Promise<ItemList | null> {
    const r = await call<ItemList>(`/m/gear-exchange/items${query(f)}`);
    return r.ok ? r.value : null;
  },
  async one(id: string): Promise<ItemPage | null> {
    const r = await call<ItemPage>(at(id));
    return r.ok ? r.value : null;
  },
  async add(d: ItemDraft): Promise<Result<Item>> {
    const r = await call<{ item: Item }>('/m/gear-exchange/items', { method: 'POST', body: d });
    return r.ok ? { ok: true, value: r.value.item } : { ok: false, message: first(r.error) };
  },
  async edit(id: string, d: ItemDraft): Promise<Result<Item>> {
    const r = await call<{ item: Item }>(at(id), { method: 'PUT', body: d });
    return r.ok ? { ok: true, value: r.value.item } : { ok: false, message: first(r.error) };
  },
  async archive(id: string, archived: boolean): Promise<boolean> {
    return (await call(`${at(id)}/archive`, { method: 'POST', body: { archived } })).ok;
  },
  async hide(id: string, hidden: boolean, reason = ''): Promise<boolean> {
    return (await call(`${at(id)}/hide`, { method: 'POST', body: { hidden, reason } })).ok;
  },
  async ask(id: string, message: string, wantedFrom?: string, wantedTo?: string): Promise<Result<{ id: string }>> {
    const r = await call<{ id: string }>(`${at(id)}/requests`, { method: 'POST', body: { message, wanted_from: wantedFrom, wanted_to: wantedTo } });
    return r.ok ? { ok: true, value: r.value } : { ok: false, message: first(r.error) };
  },
  async decide(requestId: string, action: Action): Promise<boolean> {
    return (await call(`/m/gear-exchange/requests/${encodeURIComponent(requestId)}`, { method: 'PUT', body: { action } })).ok;
  },
  async mine(): Promise<SentRequest[] | null> {
    const r = await call<{ requests: SentRequest[] }>('/m/gear-exchange/requests/mine');
    return r.ok ? r.value.requests : null;
  },
};
export type GearApi = typeof gearApi;
