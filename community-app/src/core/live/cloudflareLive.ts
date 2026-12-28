/**
 * Live (milestone 9b) on the Cloudflare data service (piece 8 of App-Switch-Map.md). The data service follows the same rules
 * as the Supabase functions in 20261113140000_ai_guide_live.sql and its later changes (who goes live, the link list, who
 * reads the link, the chat limits, the camera ceiling, Meetings and their cap); these only shape its answers, with the
 * same mapping as ./supabaseLive.ts, so the screens get identical objects.
 *
 * The three Edge Functions behind Live moved to the data service too: live-pass (POST /live/pass), realtime-room
 * (POST /meetings/realtime) and stream-video (POST /stream/video). They answer with the same statuses and bodies, so the
 * camera adapter (./camera.ts), the Realtime room (./realtimeRoom.ts) and the Stream adapter (../media/stream.ts) work
 * unchanged on top of cloudflareCameraAdapter, cloudflareRealtimeCall and dataServiceFunctions below.
 */
import type { WriteResult } from '../profile/schema';
import { pictureSrc } from '../api/supabaseApi';
import { call, completeHandoff, dataUrl, sessionToken, setSessionToken, viewAsHeaders, type DataError } from '../api/cloudflareClient';
import { noteSessionExpired } from '../api/sessionExpiry';
import type { MemberCard } from '../collab/types';
import type { FunctionsClient } from '../media/stream';
import { passCameraAdapter, type CameraAdapter } from './camera';
import type { RoomCall } from './realtimeRoom';
import type * as Mock from './mockLive';
import { asCameraProvider, CALLS_OFF_NOTE, liveSessionProblems, meetingProblems, type LiveMessage, type LiveSession, type LiveSettings, type Meeting } from './types';

const fail = <T,>(e: DataError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e?.errors ?? ['That didn’t work. Try again.'] });
const done = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
const id = (s: string) => encodeURIComponent(s);

// The same row shapes and mapping as supabaseLive.ts ------------------------------------------------------------------

interface CardRow { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null; is_ai?: boolean; ai_tag?: boolean }
const toCard = (r: CardRow | null | undefined): MemberCard | null => r
  ? { id: r.id, handle: r.handle, displayName: r.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.display_name, src: pictureSrc(r.avatar) }, ...(r.is_ai ? { isAi: true, ...(r.ai_tag === false ? { aiTagOff: true } : {}) } : {}) }
  : null;

interface SessionRow {
  id: string; kind: LiveSession['kind']; provider: string | null; title: string; description: string; status: LiveSession['status'];
  started_at: string; ended_at: string | null; resource_id: string | null; event_id?: string | null;
  space: { id: string; name: string; slug: string } | null; host: CardRow | null;
  links: { url: string | null; replay_url: string | null } | { url: string | null; replay_url: string | null }[] | null;
}
const toSession = (r: SessionRow): LiveSession => {
  const link = Array.isArray(r.links) ? r.links[0] : r.links;
  return {
    id: r.id, kind: r.kind, provider: r.provider, title: r.title, description: r.description, status: r.status, startedAt: r.started_at, endedAt: r.ended_at,
    eventId: r.event_id ?? null, resourceId: r.resource_id, space: r.space ?? { id: '', name: 'A Room', slug: '' }, host: toCard(r.host), url: link?.url ?? null, replayUrl: link?.replay_url ?? null,
  };
};
const sessions = async (path: string): Promise<LiveSession[]> => {
  const r = await call<SessionRow[]>(path);
  return r.ok && Array.isArray(r.value) ? r.value.map(toSession) : [];
};

// Live sessions -------------------------------------------------------------------------------------------------------

export const liveAccess: typeof Mock.liveAccess = async (_claimed, spaceId) => {
  const r = await call<Partial<Awaited<ReturnType<typeof Mock.liveAccess>>>>(`/live/access${spaceId ? `?space=${id(spaceId)}` : ''}`);
  const d = r.ok && r.value ? r.value : {};
  return { watch: Boolean(d.watch), goLive: Boolean(d.goLive), goLiveCamera: Boolean(d.goLiveCamera), cameraConnected: Boolean(d.cameraConnected), cameraAtCap: Boolean(d.cameraAtCap), cameraProvider: asCameraProvider(d.cameraProvider), cameraMinutesLeft: Number(d.cameraMinutesLeft ?? 0) };
};

export const liveNow: typeof Mock.liveNow = async (claimed) => (claimed.member ? sessions('/live/now') : []);

export const spaceSessions: typeof Mock.spaceSessions = async (claimed, spaceId) => (claimed.member ? sessions(`/live/spaces/${id(spaceId)}/sessions`) : []);

export const getSession: typeof Mock.getSession = async (claimed, sessionId) => {
  if (!claimed.member) return null;
  const r = await call<SessionRow | null>(`/live/sessions/${id(sessionId)}`);
  return r.ok && r.value ? toSession(r.value) : null;
};

export const startSession: typeof Mock.startSession = async (_claimed, input) => {
  const problems = liveSessionProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  return done(await call<string>('/live/sessions', { body: { space: input.spaceId, kind: input.kind, link: input.link, title: input.title, description: input.description } }));
};

export const endSession: typeof Mock.endSession = async (_claimed, sessionId, replayLink = '') => {
  const r = await call<string | null>(`/live/sessions/${id(sessionId)}/end`, { body: { replay_link: replayLink || null } });
  return r.ok ? { ok: true, value: r.value ?? null } : fail(r.error);
};

interface MessageRow { id: string; kind: LiveMessage['kind']; body: string; created_at: string; answered_at: string | null; hidden_at: string | null; author: CardRow | null }
export const listLiveMessages: typeof Mock.listLiveMessages = async (_claimed, sessionId) => {
  const r = await call<MessageRow[]>(`/live/sessions/${id(sessionId)}/messages`);
  return (r.ok && Array.isArray(r.value) ? r.value : []).map((m) => ({ id: m.id, author: toCard(m.author), kind: m.kind, body: m.body, createdAt: m.created_at, answered: Boolean(m.answered_at), hidden: Boolean(m.hidden_at) }));
};

export const postLiveMessage: typeof Mock.postLiveMessage = async (_claimed, sessionId, kind, body) =>
  done(await call<string>(`/live/sessions/${id(sessionId)}/messages`, { body: { kind, body } }));

export const moderateLiveMessage: typeof Mock.moderateLiveMessage = async (_claimed, messageId, action) => {
  const r = await call(`/live/messages/${id(messageId)}/moderate`, { body: { action } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};

interface UsageRow { settings: Record<string, unknown>; minutesThisMonth: number; nearLimit: boolean; atLimit: boolean; realtimeGbThisMonth?: number; realtimeOn?: boolean; realtimeNearCap?: boolean; realtimeAtCap?: boolean; liveGbThisMonth?: number; otherGbThisMonth?: number; liveNearCap?: boolean; liveAtCap?: boolean }
const toLiveSettings = (s: Record<string, unknown>): LiveSettings => ({
  cameraHosts: s.camera_hosts as LiveSettings['cameraHosts'], cameraProvider: asCameraProvider(s.camera_provider), cameraOn: Boolean(s.camera_on),
  monthlyMinuteCeiling: Number(s.monthly_minute_ceiling), warnAtPercent: Number(s.warn_at_percent),
  replayRetentionDays: s.replay_retention_days == null ? null : Number(s.replay_retention_days),
  meetingsOn: Boolean(s.meetings_on), meetingParticipantCap: Number(s.meeting_participant_cap ?? 10),
  meetingProvider: s.meeting_provider === 'cloudflare_realtime' ? 'cloudflare_realtime' : 'zoom',
  realtimeMonthlyGbCap: Number(s.realtime_monthly_gb_cap ?? 800), realtimeWarnPercent: Number(s.realtime_warn_percent ?? 80),
  liveMonthlyGbCap: Number(s.live_monthly_gb_cap ?? 400), liveViewerLimit: Number(s.live_viewer_limit ?? 100),
});
const toUsage = (r: UsageRow) => ({
  settings: toLiveSettings(r.settings), minutesThisMonth: Number(r.minutesThisMonth), nearLimit: r.nearLimit, atLimit: r.atLimit,
  realtimeGbThisMonth: Number(r.realtimeGbThisMonth ?? 0), realtimeOn: Boolean(r.realtimeOn), realtimeNearCap: Boolean(r.realtimeNearCap), realtimeAtCap: Boolean(r.realtimeAtCap),
  liveGbThisMonth: Number(r.liveGbThisMonth ?? 0), otherGbThisMonth: Number(r.otherGbThisMonth ?? 0), liveNearCap: Boolean(r.liveNearCap), liveAtCap: Boolean(r.liveAtCap),
});

export const liveUsage: typeof Mock.liveUsage = async () => {
  const r = await call<UsageRow>('/live/usage');
  return r.ok && r.value ? toUsage(r.value) : null;
};

/** save_live_settings answers with the new usage, so this needs no second call. */
export const saveLiveSettings: typeof Mock.saveLiveSettings = async (_claimed, patch) => {
  const r = await call<UsageRow>('/live/settings', { body: { settings: patch } });
  return r.ok && r.value ? { ok: true, value: toUsage(r.value) } : fail(r.ok ? null : r.error);
};

export const liveReplay: typeof Mock.liveReplay = async (_claimed, sessionId) => {
  const r = await call<string | null>(`/live/sessions/${id(sessionId)}/replay`);
  return r.ok && typeof r.value === 'string' && /^[a-f0-9]{32}$/.test(r.value) ? r.value : null;
};

export const resetDemoLive: typeof Mock.resetDemoLive = () => {};

// Meetings -------------------------------------------------------------------------------------------------------------

interface MeetingRow {
  id: string; title: string; description: string; starts_at: string; status: Meeting['status']; started_at: string | null; ended_at: string | null;
  space: { id: string; name: string; slug: string } | null; host: CardRow | null;
}
const toMeeting = (r: MeetingRow, counts: Record<string, number> = {}): Meeting => ({
  id: r.id, title: r.title, description: r.description, startsAt: r.starts_at, status: r.status, startedAt: r.started_at, endedAt: r.ended_at,
  space: r.space ?? { id: '', name: 'A Room', slug: '' }, host: toCard(r.host), inCall: Number(counts[r.id] ?? 0),
});
const counts = async (spaceId: string) => {
  const r = await call<Record<string, number>>(`/meetings/counts/${id(spaceId)}`);
  return r.ok && r.value && typeof r.value === 'object' ? r.value : {};
};

export const meetingAccess: typeof Mock.meetingAccess = async (_claimed, spaceId) => {
  const r = await call<Record<string, unknown>>(`/meetings/access${spaceId ? `?space=${id(spaceId)}` : ''}`);
  const d = r.ok && r.value ? r.value : {};
  return { meetingsOn: Boolean(d.meetingsOn), canHost: Boolean(d.canHost), participantCap: Number(d.participantCap ?? 10), canJoinTier: Boolean(d.canJoinTier), provider: d.provider === 'cloudflare_realtime' ? 'cloudflare_realtime' : 'zoom' };
};

export const spaceMeetings: typeof Mock.spaceMeetings = async (claimed, spaceId) => {
  if (!claimed.member) return [];
  const r = await call<MeetingRow[]>(`/meetings/spaces/${id(spaceId)}`);
  const c = await counts(spaceId);
  return (r.ok && Array.isArray(r.value) ? r.value : []).map((m) => toMeeting(m, c));
};

export const getMeeting: typeof Mock.getMeeting = async (claimed, meetingId) => {
  if (!claimed.member) return null;
  const r = await call<MeetingRow | null>(`/meetings/${id(meetingId)}`);
  if (!r.ok || !r.value) return null;
  const m = r.value;
  return toMeeting(m, m.space && m.status === 'live' ? await counts(m.space.id) : {});
};

export const scheduleMeeting: typeof Mock.scheduleMeeting = async (_claimed, input) => {
  const problems = meetingProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  return done(await call<string>('/meetings', { body: { space: input.spaceId, title: input.title, description: input.description, starts_at: input.startsAt } }));
};

const meetingAct = async (meetingId: string, act: 'start' | 'end' | 'leave'): Promise<WriteResult<true>> => {
  const r = await call(`/meetings/${id(meetingId)}/${act}`, { body: {} });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};
export const startMeeting: typeof Mock.startMeeting = async (_claimed, meetingId) => meetingAct(meetingId, 'start');
export const endMeeting: typeof Mock.endMeeting = async (_claimed, meetingId) => meetingAct(meetingId, 'end');
export const leaveMeeting: typeof Mock.leaveMeeting = async (_claimed, meetingId) => meetingAct(meetingId, 'leave');

/** As on Supabase: the real site joins through the pass (cloudflareCameraAdapter().meetingJoin), which calls meeting_join. */
export const joinMeetingDemo: typeof Mock.joinMeetingDemo = async () => ({ ok: false, errors: ['Join through the live-pass function.'] });

/** Private calls from Messages stay off, as on Supabase (they need a database change first), and nothing is created. */
export const callAccess: typeof Mock.callAccess = async () => ({ on: false, canCall: false });
export const startPrivateCall: typeof Mock.startPrivateCall = async () => fail(CALLS_OFF_NOTE);

// LIVE badges ------------------------------------------------------------------------------------------------------------

/** live_status(): ends stale sessions first, then lists the live ones this member may see. Throws on a refusal, as on Supabase. */
export const liveStatus: typeof Mock.liveStatus = async () => {
  const r = await call<Mock.LiveStatusRow[]>('/live/status');
  if (!r.ok) throw new Error(r.error.errors[0]);
  return (r.value ?? []).map((x) => ({ id: x.id, spaceId: x.spaceId, hostId: x.hostId, eventId: x.eventId ?? null, title: x.title, startedAt: x.startedAt }));
};

/**
 * The data service has no realtime feed on live_sessions yet, so this tells the page to look again when it subscribes (as
 * the Supabase channel did on SUBSCRIBED) and every 15 seconds while the page is visible; LiveStatusSync refetches
 * live_status() each time, which also catches sessions that ended.
 */
export const LIVE_POLL_MS = 15_000;
export const onLiveChange: typeof Mock.onLiveChange = (listener) => {
  let stopped = false;
  const tell = () => { if (!stopped) { try { listener({ kind: 'changed' }); } catch { /* the page's own problem */ } } };
  const first = setTimeout(tell, 0);
  const timer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') tell(); }, LIVE_POLL_MS);
  return () => { stopped = true; clearTimeout(first); clearInterval(timer); };
};

export const liveHeartbeat: typeof Mock.liveHeartbeat = async (_claimed, sessionId) => {
  const r = await call<boolean>(`/live/sessions/${id(sessionId)}/heartbeat`, { body: {} });
  return r.ok && Boolean(r.value);
};

// The functions that moved from Supabase Edge Functions ----------------------------------------------------------------

/** One call to a moved function: its status and body as they are (they carry fields like connected, ended and atCap). */
export async function functionCall(path: string, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  await completeHandoff();
  const token = sessionToken();
  const viewing = viewAsHeaders(path);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...viewing };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${dataUrl()}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    return { status: 0, body: { error: 'The Collective couldn’t be reached. Check your connection and try again.' } };
  }
  const answer: unknown = await res.json().catch(() => null);
  // A session that has ended is dropped, as cloudflareClient's call() does.
  if (res.status === 401 && token && viewing['X-View-As'] !== 'visitor') setSessionToken(null);
  if (res.status === 401 && token && answer && typeof answer === 'object') noteSessionExpired(String((answer as { error?: unknown }).error ?? ''));
  return { status: res.status, body: answer && typeof answer === 'object' && !Array.isArray(answer) ? answer as Record<string, unknown> : {} };
}

/** The camera side on the data service: passes from POST /live/pass (the live-pass function's twin). */
export function cloudflareCameraAdapter(): CameraAdapter {
  return passCameraAdapter((body) => functionCall('/live/pass', body));
}

/** Meetings on Cloudflare Realtime through POST /meetings/realtime (the realtime-room function's twin). */
export const cloudflareRealtimeCall: RoomCall = (body) => functionCall('/meetings/realtime', body);

/** Live from the camera over Cloudflare Realtime (LIVE-004). */
export const cloudflareLiveRealtimeCall: RoomCall = (body) => functionCall('/live/realtime', body);

const MOVED: Record<string, string> = { 'live-pass': '/live/pass', 'realtime-room': '/meetings/realtime', 'stream-video': '/stream/video' };

/**
 * A stand-in for supabase().functions for the moved functions, for code that takes a FunctionsClient
 * (createCloudflareStreamAdapter in ../media/stream.ts). A refusal comes back as { error: { message } } with the
 * function's own words; a function that hasn't moved says so.
 */
export const dataServiceFunctions: FunctionsClient = {
  functions: {
    async invoke(name, options) {
      const path = MOVED[name];
      if (!path) return { data: null, error: { message: `This part of the Collective hasn’t moved to the new data service yet (${name}).` } };
      const r = await functionCall(path, (options.body ?? {}) as Record<string, unknown>);
      if (r.status === 200) return { data: r.body, error: null };
      return { data: null, error: { message: typeof r.body.error === 'string' ? r.body.error : `The data service answered ${r.status}.` } };
    },
  },
};
