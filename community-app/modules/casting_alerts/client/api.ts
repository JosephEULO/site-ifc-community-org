/** Casting alerts' calls to the data service (its worker/routes.js), through the app's public door. */
import { call, type DataError } from '@/core/public';

export type UnionChoice = 'any' | 'non_union' | 'union';
export interface Alert {
  role_kinds: string[]; production_types: string[]; place: string; include_remote: boolean; union_status: UnionChoice;
  paid_only: boolean; push: boolean; paused: boolean; created_at?: string | null; updated_at?: string | null;
}
export interface Choices { role_kinds: string[]; production_types: string[]; union_status: UnionChoice[]; place_max: number; daily_cap: number }
export interface AlertPage { alert: Alert | null; empty: Alert; choices: Choices }
export interface Recent { call_id: string; title: string; location: string; remote: boolean; paid: boolean; closes_on: string | null; open: boolean; alerted_at: string }
export type Result<T> = { ok: true; value: T } | { ok: false; error: DataError };

export const alertsApi = {
  async load(): Promise<AlertPage | null> {
    const r = await call<AlertPage>('/m/casting-alerts/alert');
    return r.ok ? r.value : null;
  },
  save(alert: Alert): Promise<Result<{ alert: Alert }>> {
    return call<{ alert: Alert }>('/m/casting-alerts/alert', { method: 'PUT', body: alert });
  },
  stop(): Promise<Result<true>> {
    return call<true>('/m/casting-alerts/alert', { method: 'DELETE' });
  },
  async recent(): Promise<Recent[]> {
    const r = await call<Recent[]>('/m/casting-alerts/recent');
    return r.ok ? r.value : [];
  },
};
export type AlertsApi = typeof alertsApi;
