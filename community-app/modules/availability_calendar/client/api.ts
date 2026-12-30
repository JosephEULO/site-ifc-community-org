/** availability_calendar's calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type RangeState = 'available' | 'booked';
export interface Range { starts_on: string; ends_on: string; state: RangeState; note: string }
export interface Person { profile_id: string; handle: string; display_name: string; headline: string }
export interface Summary { next_available: string | null; ranges: Range[] }

/** A saved list, or the reasons it was refused, in the member's words from the data service. */
export type SaveResult = { ok: true; ranges: Range[] } | { ok: false; errors: string[] };

export interface AvailabilityApi {
  mine(): Promise<Range[] | null>;
  save(ranges: Range[]): Promise<SaveResult>;
  summary(memberId: string): Promise<Summary | null>;
  search(from: string, to: string, side?: 'actors' | 'crew'): Promise<{ ok: true; people: Person[] } | { ok: false; errors: string[] }>;
}

const BASE = '/m/availability-calendar';

export const availabilityApi: AvailabilityApi = {
  async mine() {
    const r = await call<{ ranges: Range[] }>(`${BASE}/me`);
    return r.ok ? r.value.ranges : null;
  },
  async save(ranges) {
    const r = await call<{ ranges: Range[] }>(`${BASE}/me`, { method: 'PUT', body: { ranges } });
    return r.ok ? { ok: true, ranges: r.value.ranges } : { ok: false, errors: r.error.errors };
  },
  async summary(memberId) {
    const r = await call<Summary>(`${BASE}/member/${encodeURIComponent(memberId)}`);
    return r.ok ? r.value : null;
  },
  async search(from, to, side) {
    const q = new URLSearchParams({ from, to, ...(side ? { side } : {}) });
    const r = await call<{ people: Person[] }>(`${BASE}/search?${q}`);
    return r.ok ? { ok: true, people: r.value.people } : { ok: false, errors: r.error.errors };
  },
};
