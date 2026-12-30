/** Location library's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export const KINDS = ['house', 'apartment', 'office', 'restaurant_bar', 'shop', 'warehouse', 'outdoor', 'street', 'studio', 'school', 'church', 'vehicle', 'other'] as const;
export const FEATURES = ['parking', 'power', 'restroom', 'step_free', 'quiet', 'natural_light', 'wifi', 'green_room', 'night_ok', 'large_crew_ok'] as const;
export type Kind = (typeof KINDS)[number];
export type Feature = (typeof FEATURES)[number];
export type View = 'all' | 'saved' | 'mine';

export interface Place {
  id: string; name: string; kind: Kind; area: string; description: string; features: Feature[];
  access_notes: string; permit_notes: string; status: 'live' | 'archived' | 'hidden'; hidden_reason: string | null;
  created_at: string; updated_at: string; owner: { handle: string | null; display_name: string }; mine: boolean;
  saved: boolean; saves: number;
}
export interface PlaceList { places: Place[]; next: string | null; can_hide: boolean; limits: { live: number } }
export interface PlaceDraft {
  name: string; kind: Kind | ''; area: string; description: string; features: Feature[]; access_notes: string; permit_notes: string;
}
export interface Filters { q?: string; kind?: Kind | ''; feature?: Feature | ''; view?: View; cursor?: string | null }
/** A save's answer: the place, or the service's plain reason it was refused. */
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

const first = (e: { errors: string[] }) => e.errors[0] ?? 'That didn’t work. Try again.';
const q = (f: Filters) => {
  const p = new URLSearchParams();
  if (f.q?.trim()) p.set('q', f.q.trim());
  if (f.kind) p.set('kind', f.kind);
  if (f.feature) p.set('feature', f.feature);
  if (f.view && f.view !== 'all') p.set('view', f.view);
  if (f.cursor) p.set('cursor', f.cursor);
  const s = p.toString();
  return s ? `?${s}` : '';
};
const at = (id: string) => `/m/location-library/places/${encodeURIComponent(id)}`;

export const locationsApi = {
  async list(f: Filters = {}): Promise<PlaceList | null> {
    const r = await call<PlaceList>(`/m/location-library/places${q(f)}`);
    return r.ok ? r.value : null;
  },
  async one(id: string): Promise<{ place: Place; can_hide: boolean } | null> {
    const r = await call<{ place: Place; can_hide: boolean }>(at(id));
    return r.ok ? r.value : null;
  },
  async add(d: PlaceDraft): Promise<Result<Place>> {
    const r = await call<{ place: Place }>('/m/location-library/places', { method: 'POST', body: d });
    return r.ok ? { ok: true, value: r.value.place } : { ok: false, message: first(r.error) };
  },
  async edit(id: string, d: PlaceDraft): Promise<Result<Place>> {
    const r = await call<{ place: Place }>(at(id), { method: 'PUT', body: d });
    return r.ok ? { ok: true, value: r.value.place } : { ok: false, message: first(r.error) };
  },
  async archive(id: string, archived: boolean): Promise<boolean> {
    return (await call(`${at(id)}/archive`, { method: 'POST', body: { archived } })).ok;
  },
  async hide(id: string, hidden: boolean, reason = ''): Promise<boolean> {
    return (await call(`${at(id)}/hide`, { method: 'POST', body: { hidden, reason } })).ok;
  },
  async save(id: string, saved: boolean): Promise<boolean> {
    return (await call(`${at(id)}/save`, { method: 'PUT', body: { saved } })).ok;
  },
};
export type LocationsApi = typeof locationsApi;
