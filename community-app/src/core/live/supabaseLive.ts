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
import { liveSessionProblems, type LiveMessage, type LiveSession, type LiveSettings } from './types';

const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const db = () => supabase();

interface CardRow { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null; is_ai?: boolean }
const toCard = (r: CardRow | null | undefined): MemberCard | null => r
  ? { id: r.id, handle: r.handle, displayName: r.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.display_name, src: pictureSrc(r.avatar) }, ...(r.is_ai ? { isAi: true } : {}) }
  : null;

interface SessionRow {
  id: string; kind: LiveSession['kind']; provider: string | null; title: string; description: string; status: LiveSession['status'];
  started_at: string; ended_at: string | null; resource_id: string | null;
  space: { id: string; name: string; slug: string } | null; host: CardRow | null;
  links: { url: string | null; replay_url: string | null } | { url: string | null; replay_url: string | null }[] | null;
}
const SESSION = 'id, kind, provider, title, description, status, started_at, ended_at, resource_id, space:spaces(id, name, slug), host:profiles!live_sessions_host_id_fkey(id, handle, display_name, avatar, is_ai), links:live_session_links(url, replay_url)';
const toSession = (r: SessionRow): LiveSession => {
  const link = Array.isArray(r.links) ? r.links[0] : r.links;
  return {
    id: r.id, kind: r.kind, provider: r.provider, title: r.title, description: r.description, status: r.status, startedAt: r.started_at, endedAt: r.ended_at,
    resourceId: r.resource_id, space: r.space ?? { id: '', name: 'A Space', slug: '' }, host: toCard(r.host), url: link?.url ?? null, replayUrl: link?.replay_url ?? null,
  };
};

export const liveAccess: typeof Mock.liveAccess = async (_claimed, spaceId) => {
  const { data } = await db().rpc('live_access', { space: spaceId ?? null });
  const d = (data ?? {}) as Partial<Awaited<ReturnType<typeof Mock.liveAccess>>>;
  return { watch: Boolean(d.watch), goLive: Boolean(d.goLive), goLiveCamera: Boolean(d.goLiveCamera), cameraConnected: Boolean(d.cameraConnected), cameraProvider: d.cameraProvider === 'agora' ? 'agora' : 'cloudflare_stream', cameraMinutesLeft: Number(d.cameraMinutesLeft ?? 0) };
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
  const { data } = await db().from('live_messages').select('id, kind, body, created_at, answered_at, hidden_at, author:profiles!live_messages_author_id_fkey(id, handle, display_name, avatar, is_ai)')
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

interface UsageRow { settings: Record<string, unknown>; minutesThisMonth: number; nearLimit: boolean; atLimit: boolean }
const toLiveSettings = (s: Record<string, unknown>): LiveSettings => ({
  cameraHosts: s.camera_hosts as LiveSettings['cameraHosts'], cameraProvider: s.camera_provider === 'agora' ? 'agora' : 'cloudflare_stream', cameraOn: Boolean(s.camera_on),
  monthlyMinuteCeiling: Number(s.monthly_minute_ceiling), warnAtPercent: Number(s.warn_at_percent),
  replayRetentionDays: s.replay_retention_days == null ? null : Number(s.replay_retention_days),
});
export const liveUsage: typeof Mock.liveUsage = async () => {
  const { data, error } = await db().rpc('live_usage');
  if (error || !data) return null;
  const r = data as UsageRow;
  return { settings: toLiveSettings(r.settings), minutesThisMonth: Number(r.minutesThisMonth), nearLimit: r.nearLimit, atLimit: r.atLimit };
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
