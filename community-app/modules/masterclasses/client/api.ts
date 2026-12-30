/** masterclasses' calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export interface Masterclass {
  eventId: string; title: string; summary: string; startsAt: string; endsAt: string | null; online: boolean; location: string;
  status: string; plusOnly: boolean; ended: boolean;
  instructor: { name: string | null; handle: string | null; bio: string };
  recording: string | null; recordingLocked: boolean;
}
export interface ManagedEvent {
  eventId: string; title: string; startsAt: string; inRoom: boolean; isMasterclass: boolean;
  instructorProfileId: string | null; instructorMemberName: string | null; instructorName: string; instructorBio: string;
  recordingUrl: string | null; plusOnly: boolean;
}
export interface MasterclassFields { instructorHandle?: string; instructorProfileId?: string; instructorName?: string; instructorBio?: string; recordingUrl?: string | null; plusOnly?: boolean }

const BASE = '/m/masterclasses';
export const listMasterclasses = () => call<{ upcoming: Masterclass[]; past: Masterclass[] }>(`${BASE}/list`);
export const listEvents = () => call<{ events: ManagedEvent[] }>(`${BASE}/manage/events`);
export const saveMasterclass = (eventId: string, f: MasterclassFields) => call<{ ok: true }>(`${BASE}/manage/${encodeURIComponent(eventId)}`, { method: 'PUT', body: f });
export const unmarkMasterclass = (eventId: string) => call<{ ok: true }>(`${BASE}/manage/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
