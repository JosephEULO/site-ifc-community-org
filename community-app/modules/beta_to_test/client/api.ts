/** Pilot HQ › To test's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type Device = 'desktop' | 'tablet' | 'mobile';
export type Answer = 'works' | 'problem' | 'skip';
export type PhaseId = 'desktop' | 'mobile' | 'tablet' | 'release_candidate';
export interface Phase { id: PhaseId; device: Device | null; starts_on: string; ends_on: string }
export interface Mine { answer: Answer; note: string; answered_at: string }
export interface Item {
  id: string; position: number; title: string; steps: string; link: string | null; retired: boolean;
  mine: Partial<Record<Device, Mine>>; testers: number; untested_on: Device[];
}
export interface ToTestList {
  phase: Phase & { now: boolean }; phases: Phase[]; points_on: boolean; daily_cap: number; used_today: number;
  done: Record<Device, number>; total: number; can_edit: boolean; items: Item[];
}
export interface Saved { id: string; device: Device; answer: Answer; note: string; points: number; phase_done: boolean }
export interface ItemDraft { title: string; steps: string; link: string }

export const toTestApi = {
  async list(phase?: PhaseId): Promise<ToTestList | null> {
    const r = await call<ToTestList>(`/m/beta-to-test/items${phase ? `?phase=${phase}` : ''}`);
    return r.ok ? r.value : null;
  },
  async answer(id: string, device: Device, answer: Answer, note = ''): Promise<Saved | null> {
    const r = await call<Saved>(`/m/beta-to-test/items/${encodeURIComponent(id)}/answer`, { method: 'PUT', body: { device, answer, note } });
    return r.ok ? r.value : null;
  },
  async add(phaseId: PhaseId, d: ItemDraft): Promise<boolean> {
    return (await call('/m/beta-to-test/items', { method: 'POST', body: { phase_id: phaseId, title: d.title, steps: d.steps, link: d.link.trim() || null } })).ok;
  },
  async edit(id: string, d: ItemDraft): Promise<boolean> {
    return (await call(`/m/beta-to-test/items/${encodeURIComponent(id)}`, { method: 'PUT', body: { title: d.title, steps: d.steps, link: d.link.trim() || null } })).ok;
  },
  async retire(id: string, retired: boolean): Promise<boolean> {
    return (await call(`/m/beta-to-test/items/${encodeURIComponent(id)}/retire`, { body: { retired } })).ok;
  },
};
export type ToTestApi = typeof toTestApi;
