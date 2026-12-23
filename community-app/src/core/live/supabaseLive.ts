/**
 * Live (milestone 9b) on the real backend. Row-level security and the functions in
 * supabase/migrations/20261113140000_ai_guide_live.sql do every check (who goes live, the link list, who reads the link,
 * the chat limits, the camera ceiling); these only shape rows for the screens.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import type { WriteResult } from '../profile/schema';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import type { MemberCard } from '../collab/types';
import type * as Mock from './mockLive';
import { asCameraProvider, CALLS_OFF_NOTE, liveSessionProblems, meetingProblems, type LiveMessage, type LiveSession, type LiveSettings, type Meeting } from './types';

const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const db = () => supabase();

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
const SESSION = 'id, event_id, kind, provider, title, description, status, started_at, ended_at, resource_id, space:spaces(id, name, slug), host:profiles!live_sessions_host_id_fkey(id, handle, display_name, avatar, is_ai, ai_tag), links:live_session_links(url, replay_url)';
const toSession = (r: SessionRow): LiveSession => {
  const link = Array.isArray(r.links) ? r.links[0] : r.links;
  return {
    id: r.id, kind: r.kind, provider: r.provider, title: r.title, description: r.description, status: r.status, startedAt: r.started_at, endedAt: r.ended_at,
    eventId: r.event_id ?? null, resourceId: r.resource_id, space: r.space ?? { id: '', name: 'A Room', slug: '' }, host: toCard(r.host), url: link?.url ?? null, replayUrl: link?.replay_url ?? null,
  };
};

export const liveAccess: typeof Mock.liveAccess = async (_claimed, spaceId) => {
  const { data } = await db().rpc('live_access', { space: spaceId ?? null });
  const d = (data ?? {}) as Partial<Awaited<ReturnType<typeof Mock.liveAccess>>>;
  return { watch: Boolean(d.watch), goLive: Boolean(d.goLive), goLiveCamera: Boolean(d.goLiveCamera), cameraConnected: Boolean(d.cameraConnected), cameraAtCap: false, cameraProvider: asCameraProvider(d.cameraProvider), cameraMinutesLeft: Number(d.cameraMinutesLeft ?? 0) };
};

export const liveNow: typeof Mock.liveNow = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('live_sessions').select(SESSION).eq('status', 'live').order('started_at', { ascending: false }).limit(20);
  return ((data ?? []) as unknown as SessionRow[]).map(toSession);
};

export const spaceSessions: typeof Mock.spaceSessions = async (claimed, spaceId) => {
  if (!claimed.member) return [];
  const { data } = await db().from('live_sessions').select(SESSION).eq('space_id', spaceId).order('started_at', { ascending: false }).limit(10);
  return ((data ?? []) as unknown as SessionRow[]).map(toSession);
};

export const getSession: typeof Mock.getSession = async (claimed, id) => {
  if (!claimed.member) return null;
  const { data } = await db().from('live_sessions').select(SESSION).eq('id', id).maybeSingle();
  return data ? toSession(data as unknown as SessionRow) : null;
};

export const startSession: typeof Mock.startSession = async (_claimed, input) => {
  const problems = liveSessionProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('start_live_session', { space: input.spaceId, kind: input.kind, link: input.link, title: input.title, description: input.description });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const endSession: typeof Mock.endSession = async (_claimed, id, replayLink = '') => {
  const { data, error } = await db().rpc('end_live_session', { session: id, replay_link: replayLink || null });
  return error ? fail(error) : { ok: true, value: (data as string | null) ?? null };
};

interface MessageRow { id: string; kind: LiveMessage['kind']; body: string; created_at: string; answered_at: string | null; hidden_at: string | null; author: CardRow | null }
export const listLiveMessages: typeof Mock.listLiveMessages = async (_claimed, sessionId) => {
  const { data } = await db().from('live_messages').select('id, kind, body, created_at, answered_at, hidden_at, author:profiles!live_messages_author_id_fkey(id, handle, display_name, avatar, is_ai, ai_tag)')
    .eq('session_id', sessionId).order('created_at').limit(300);
  return ((data ?? []) as unknown as MessageRow[]).map((m) => ({ id: m.id, author: toCard(m.author), kind: m.kind, body: m.body, createdAt: m.created_at, answered: Boolean(m.answered_at), hidden: Boolean(m.hidden_at) }));
};

export const postLiveMessage: typeof Mock.postLiveMessage = async (_claimed, sessionId, kind, body) => {
  const { data, error } = await db().rpc('post_live_message', { session: sessionId, kind, body });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const moderateLiveMessage: typeof Mock.moderateLiveMessage = async (_claimed, messageId, action) => {
  const { error } = await db().rpc('moderate_live_message', { message: messageId, action });
  return error ? fail(error) : { ok: true, value: true };
};

interface UsageRow { settings: Record<string, unknown>; minutesThisMonth: number; nearLimit: boolean; atLimit: boolean; realtimeGbThisMonth?: number; realtimeOn?: boolean; realtimeNearCap?: boolean; realtimeAtCap?: boolean }
const toLiveSettings = (s: Record<string, unknown>): LiveSettings => ({
  cameraHosts: s.camera_hosts as LiveSettings['cameraHosts'], cameraProvider: asCameraProvider(s.camera_provider), cameraOn: Boolean(s.camera_on),
  monthlyMinuteCeiling: Number(s.monthly_minute_ceiling), warnAtPercent: Number(s.warn_at_percent),
  replayRetentionDays: s.replay_retention_days == null ? null : Number(s.replay_retention_days),
  meetingsOn: Boolean(s.meetings_on), meetingParticipantCap: Number(s.meeting_participant_cap ?? 10),
  meetingProvider: s.meeting_provider === 'cloudflare_realtime' ? 'cloudflare_realtime' : 'zoom',
  realtimeMonthlyGbCap: Number(s.realtime_monthly_gb_cap ?? 800), realtimeWarnPercent: Number(s.realtime_warn_percent ?? 80),
  liveMonthlyGbCap: 400, liveViewerLimit: 100,
});
export const liveUsage: typeof Mock.liveUsage = async () => {
  const { data, error } = await db().rpc('live_usage');
  if (error || !data) return null;
  const r = data as UsageRow;
  return {
    settings: toLiveSettings(r.settings), minutesThisMonth: Number(r.minutesThisMonth), nearLimit: r.nearLimit, atLimit: r.atLimit,
    realtimeGbThisMonth: Number(r.realtimeGbThisMonth ?? 0), realtimeOn: Boolean(r.realtimeOn), realtimeNearCap: Boolean(r.realtimeNearCap), realtimeAtCap: Boolean(r.realtimeAtCap),
    // Live over Cloudflare Realtime (LIVE-004) runs on the Cloudflare data service only.
    liveGbThisMonth: 0, otherGbThisMonth: Number(r.realtimeGbThisMonth ?? 0), liveNearCap: false, liveAtCap: false,
  };
};

export const saveLiveSettings: typeof Mock.saveLiveSettings = async (claimed, patch) => {
  const { error } = await db().rpc('save_live_settings', { settings: patch });
  if (error) return fail(error);
  const u = await liveUsage(claimed);
  return u ? { ok: true, value: u } : fail(null);
};

export const liveReplay: typeof Mock.liveReplay = async (_claimed, sessionId) => {
  const { data } = await db().rpc('live_replay', { session: sessionId });
  return typeof data === 'string' && /^[a-f0-9]{32}$/.test(data) ? data : null;
};

export const resetDemoLive: typeof Mock.resetDemoLive = () => {};

// Meetings (public.schedule_meeting and friends in 20261114100000_more_live_providers.sql) ------------------------------

interface MeetingRow {
  id: string; title: string; description: string; starts_at: string; status: Meeting['status']; started_at: string | null; ended_at: string | null;
  space: { id: string; name: string; slug: string } | null; host: CardRow | null;
}
const MEETING = 'id, title, description, starts_at, status, started_at, ended_at, space:spaces(id, name, slug), host:profiles!meetings_host_id_fkey(id, handle, display_name, avatar, is_ai, ai_tag)';
const toMeeting = (r: MeetingRow, counts: Record<string, number> = {}): Meeting => ({
  id: r.id, title: r.title, description: r.description, startsAt: r.starts_at, status: r.status, startedAt: r.started_at, endedAt: r.ended_at,
  space: r.space ?? { id: '', name: 'A Room', slug: '' }, host: toCard(r.host), inCall: Number(counts[r.id] ?? 0),
});
const counts = async (spaceId: string) => ((await db().rpc('meeting_counts', { space: spaceId })).data ?? {}) as Record<string, number>;

export const meetingAccess: typeof Mock.meetingAccess = async (_claimed, spaceId) => {
  const { data } = await db().rpc('meeting_access', { space: spaceId ?? null });
  const d = (data ?? {}) as Record<string, unknown>;
  return { meetingsOn: Boolean(d.meetingsOn), canHost: Boolean(d.canHost), participantCap: Number(d.participantCap ?? 10), canJoinTier: Boolean(d.canJoinTier), provider: d.provider === 'cloudflare_realtime' ? 'cloudflare_realtime' : 'zoom' };
};

export const spaceMeetings: typeof Mock.spaceMeetings = async (claimed, spaceId) => {
  if (!claimed.member) return [];
  const { data } = await db().from('meetings').select(MEETING).eq('space_id', spaceId).neq('status', 'ended').order('starts_at').limit(20);
  const c = await counts(spaceId);
  return ((data ?? []) as unknown as MeetingRow[]).map((r) => toMeeting(r, c));
};

export const getMeeting: typeof Mock.getMeeting = async (claimed, id) => {
  if (!claimed.member) return null;
  const { data } = await db().from('meetings').select(MEETING).eq('id', id).maybeSingle();
  if (!data) return null;
  const r = data as unknown as MeetingRow;
  return toMeeting(r, r.space && r.status === 'live' ? await counts(r.space.id) : {});
};

export const scheduleMeeting: typeof Mock.scheduleMeeting = async (_claimed, input) => {
  const problems = meetingProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('schedule_meeting', { space: input.spaceId, title: input.title, description: input.description, starts_at: input.startsAt });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const startMeeting: typeof Mock.startMeeting = async (_claimed, id) => {
  const { error } = await db().rpc('start_meeting', { meeting: id });
  return error ? fail(error) : { ok: true, value: true };
};

export const endMeeting: typeof Mock.endMeeting = async (_claimed, id) => {
  const { error } = await db().rpc('end_meeting', { meeting: id });
  return error ? fail(error) : { ok: true, value: true };
};

export const leaveMeeting: typeof Mock.leaveMeeting = async (_claimed, id) => {
  const { error } = await db().rpc('meeting_leave', { meeting: id });
  return error ? fail(error) : { ok: true, value: true };
};

/** The real site joins through the live-pass function (index.ts), which calls public.meeting_join. */
export const joinMeetingDemo: typeof Mock.joinMeetingDemo = async () => ({ ok: false, errors: ['Join through the live-pass function.'] });

/**
 * Private calls from Messages need a database change first (a meeting with two members and no Space, and the join rule for
 * it), so on the real site they stay off and nothing is created.
 */
export const callAccess: typeof Mock.callAccess = async () => ({ on: false, canCall: false });
export const startPrivateCall: typeof Mock.startPrivateCall = async () => fail(CALLS_OFF_NOTE);

/**
 * LIVE badges (supabase/migrations/20261115180000_live_status.sql): live_status() ends stale sessions first, then lists
 * the live ones this member may see (row-level security decides). The realtime feed on live_sessions tells every open
 * page the moment one starts or ends; the channel reconnects by itself and we refetch when it does.
 */
export const liveStatus: typeof Mock.liveStatus = async () => {
  const { data, error } = await db().rpc('live_status');
  if (error) throw error;
  return ((data ?? []) as Mock.LiveStatusRow[]).map((r) => ({ id: r.id, spaceId: r.spaceId, hostId: r.hostId, eventId: r.eventId ?? null, title: r.title, startedAt: r.startedAt }));
};

let channelSeq = 0;
export const onLiveChange: typeof Mock.onLiveChange = (listener) => {
  const channel = db().channel(`live-status-${++channelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'live_sessions' }, (payload) => {
      const row = (payload.new ?? {}) as { id?: string; status?: string };
      const old = (payload.old ?? {}) as { id?: string };
      if (payload.eventType === 'DELETE' && old.id) listener({ kind: 'ended', id: old.id });
      else if (row.status === 'ended' && row.id) listener({ kind: 'ended', id: row.id });
      else listener({ kind: 'changed' });
    })
    .subscribe((status) => { if (status === 'SUBSCRIBED') listener({ kind: 'changed' }); });
  return () => { void db().removeChannel(channel); };
};

export const liveHeartbeat: typeof Mock.liveHeartbeat = async (_claimed, sessionId) => {
  const { data, error } = await db().rpc('live_heartbeat', { session: sessionId });
  return !error && Boolean(data);
};
