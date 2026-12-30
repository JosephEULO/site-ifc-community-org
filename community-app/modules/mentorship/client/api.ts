/** mentorship's calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export interface Person { id?: string; name: string; handle: string | null }
export interface Mentor { id: string; name: string; handle: string; topics: string[]; roles: string[]; bio: string; capacity: number; open?: number; status?: MentorStatus }
export type MentorStatus = 'pending' | 'approved' | 'paused' | 'removed';
export interface MyMentorProfile { topics: string[]; roles: string[]; bio: string; capacity: number; status: MentorStatus }
export interface MentorshipRequest { id: string; note: string; status: 'pending' | 'accepted' | 'declined' | 'withdrawn'; createdAt: string; other: { name: string; handle: string | null } | null }
export interface Pair {
  id: string; status: 'active' | 'ended'; startedAt: string; endedAt: string | null; endReason: string;
  checkinEveryDays: number; lastCheckinAt: string | null; nextCheckinAt: string | null; mentor: Person | null; mentee: Person | null;
}
export interface Mine { mentor: MyMentorProfile | null; sent: MentorshipRequest[]; received: MentorshipRequest[]; pairs: (Pair & { you: 'mentor' | 'mentee' })[] }
export interface Thread { pair: Pair; you: 'mentor' | 'mentee' | 'team'; canWrite: boolean; messages: { id: string; mine: boolean; by: 'mentor' | 'mentee' | 'team'; body: string; at: string }[] }
export interface Managed { mentors: Mentor[]; pairs: Pair[]; reports: { id: string; pairId: string; reason: string; at: string; reporter: string | null }[] }

const BASE = '/m/mentorship';
const enc = encodeURIComponent;
export const listMentors = (topic = '') => call<{ mentors: Mentor[] }>(`${BASE}/mentors${topic ? `?topic=${enc(topic)}` : ''}`);
export const getMine = () => call<Mine>(`${BASE}/me`);
export const saveMentorProfile = (p: { topics: string[]; roles: string[]; bio: string; capacity: number; paused?: boolean }) => call<{ status: MentorStatus }>(`${BASE}/mentors/me`, { method: 'POST', body: p });
export const sendRequest = (mentorId: string, note: string) => call<{ id: string }>(`${BASE}/requests`, { method: 'POST', body: { mentorId, note } });
export const answerRequest = (id: string, action: 'accept' | 'decline' | 'withdraw') => call<{ status: string; pairId?: string }>(`${BASE}/requests/${enc(id)}/${action}`, { method: 'POST', body: {} });
export const getThread = (id: string) => call<Thread>(`${BASE}/pairs/${enc(id)}`);
export const postMessage = (id: string, body: string) => call<{ id: string }>(`${BASE}/pairs/${enc(id)}/messages`, { method: 'POST', body: { body } });
export const checkIn = (id: string) => call<{ lastCheckinAt: string }>(`${BASE}/pairs/${enc(id)}/checkin`, { method: 'POST', body: {} });
export const endPair = (id: string, reason: string) => call<{ status: 'ended' }>(`${BASE}/pairs/${enc(id)}/end`, { method: 'POST', body: { reason } });
export const reportPair = (id: string, reason: string) => call<{ ok: true }>(`${BASE}/pairs/${enc(id)}/report`, { method: 'POST', body: { reason } });
export const getManaged = () => call<Managed>(`${BASE}/manage`);
export const setMentorStatus = (id: string, status: 'approved' | 'paused' | 'removed') => call<{ status: string }>(`${BASE}/manage/mentors/${enc(id)}`, { method: 'POST', body: { status } });
export const closeReport = (id: string) => call<{ ok: true }>(`${BASE}/manage/reports/${enc(id)}/close`, { method: 'POST', body: {} });

/** "Directing, Producing" from what a mentor typed: trimmed, no empties, at most eight. */
export const splitList = (s: string, max = 8) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, max);
