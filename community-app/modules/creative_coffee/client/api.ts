/** Creative Coffee's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export const HOW = ['video', 'in_person', 'either'] as const;
export type How = (typeof HOW)[number];
export type Mark = 'met' | 'missed';
export interface Settings { how: How; area: string; about: string; paused: boolean; joined_at: string }
export interface Partner { gone: boolean; handle: string | null; display_name: string | null; how: How | null; area: string; about: string }
export interface Pairing { id: string; round_id: string; starts_on: string; ends_on: string; open: boolean; mark: Mark | null; partners: Partner[] }
export interface CoffeeState {
  me: Settings | null; round: { id: string; starts_on: string; ends_on: string } | null; pair: Pairing | null; past: Pairing[]; can_run: boolean;
}
export interface RoundRow { id: string; starts_on: string; ends_on: string; status: 'open' | 'closed'; unpaired: number; groups: number; met: number }
export interface AdminState { members: number; paused: number; rounds: RoundRow[] }
export interface SettingsDraft { how: How; area: string; about: string; paused: boolean }
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

const first = (e: { errors: string[] }) => e.errors[0] ?? 'That didn’t work. Try again.';

export const coffeeApi = {
  async state(): Promise<CoffeeState | null> {
    const r = await call<CoffeeState>('/m/creative-coffee/me');
    return r.ok ? r.value : null;
  },
  async save(d: SettingsDraft): Promise<Result<Settings>> {
    const r = await call<{ me: Settings }>('/m/creative-coffee/me', { method: 'PUT', body: d });
    return r.ok ? { ok: true, value: r.value.me } : { ok: false, message: first(r.error) };
  },
  async leave(): Promise<boolean> {
    return (await call('/m/creative-coffee/me', { method: 'DELETE' })).ok;
  },
  async mark(pairId: string, mark: Mark): Promise<boolean> {
    return (await call(`/m/creative-coffee/pairs/${encodeURIComponent(pairId)}/mark`, { method: 'PUT', body: { mark } })).ok;
  },
  async admin(): Promise<AdminState | null> {
    const r = await call<AdminState>('/m/creative-coffee/admin');
    return r.ok ? r.value : null;
  },
  async startRound(startsOn: string, endsOn: string): Promise<Result<{ groups: number; unpaired: number; people: number }>> {
    const r = await call<{ groups: number; unpaired: number; people: number }>('/m/creative-coffee/rounds', { method: 'POST', body: { starts_on: startsOn || undefined, ends_on: endsOn || undefined } });
    return r.ok ? { ok: true, value: r.value } : { ok: false, message: first(r.error) };
  },
  async closeRound(id: string): Promise<boolean> {
    return (await call(`/m/creative-coffee/rounds/${encodeURIComponent(id)}/close`, { method: 'PUT' })).ok;
  },
};
export type CoffeeApi = typeof coffeeApi;
