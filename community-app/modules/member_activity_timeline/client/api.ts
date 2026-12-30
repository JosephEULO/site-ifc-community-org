/** Member activity timeline's calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export const SHOWN = ['only_me', 'members'] as const;
export type Shown = (typeof SHOWN)[number];
export type ItemKind = 'joined' | 'post' | 'project' | 'challenge' | 'project_joined' | 'challenge_joined' | 'event';
export interface Item { kind: ItemKind; id: string | null; title: string; at: string }
export interface Person { handle: string | null; display_name: string }
export interface MyTimeline { shown: Shown; person: Person; items: Item[]; next: string | null }
export interface TheirTimeline { own: boolean; person: Person; items: Item[]; next: string | null }

const q = (before?: string | null) => (before ? `?before=${encodeURIComponent(before)}` : '');

export const timelineApi = {
  async mine(before?: string | null): Promise<MyTimeline | null> {
    const r = await call<MyTimeline>(`/m/member-activity-timeline/me${q(before)}`);
    return r.ok ? r.value : null;
  },
  /** Another member's timeline; 'hidden' when they don't show it (or aren't here). */
  async theirs(handle: string, before?: string | null): Promise<TheirTimeline | 'hidden' | null> {
    const r = await call<TheirTimeline>(`/m/member-activity-timeline/u/${encodeURIComponent(handle)}${q(before)}`);
    if (r.ok) return r.value;
    return r.error.status === 404 && r.error.error === 'refused' ? 'hidden' : null;
  },
  async choose(shown: Shown): Promise<boolean> {
    return (await call('/m/member-activity-timeline/me', { method: 'PUT', body: { shown } })).ok;
  },
};
export type TimelineApi = typeof timelineApi;
