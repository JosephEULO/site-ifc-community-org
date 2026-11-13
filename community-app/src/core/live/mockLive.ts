/**
 * DEMO Live (milestone 9b), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113140000_ai_guide_live.sql and supabase/tests/aiGuideLive.test.ts):
 *   - the Super Admin, community moderators and a Space's own moderators go live; never an AI account;
 *   - links come only from the fixed list (src/core/richtext/embeds.ts), rebuilt from the stream's id;
 *   - members see a session in Spaces they can see; only those with Live's tier get the link, the chat and questions;
 *   - Space members are told under "Live sessions in my Spaces"; on end the replay goes into that Space's library;
 *   - camera Live (Cloudflare Stream Live by default, or Agora) waits until it is switched on and stops at the monthly
 *     minute ceiling.
 * One sample session is live in the Lounge. Saved to this browser only; nothing is streamed.
 */
import { store } from '../api/store';
import { adminStore, spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import { communityStore } from '../api/communityStore';
import { buildViewer } from '../api/mockApi';
import { LOUNGE_SPACE_ID } from '../api/seed';
import { canModerate, canModerateInSpace, isSuperAdmin } from '../permissions';
import { accessFor } from '../membership/moduleAccess';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { liveEmbedFromUrl } from '../richtext/embeds';
import type { WriteResult } from '../profile/schema';
import type { Space, Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import {
  DEFAULT_LIVE_SETTINGS, LIVE_LIMITS, liveSessionProblems, type LiveAccess, type LiveMessage, type LiveSession, type LiveSettings, type LiveUsage,
  type NewLiveSession,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (id: string | null | undefined): MemberCard | null => { const m = id ? store.byId(id) : undefined; return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null; };

interface StoredSession extends Omit<LiveSession, 'space' | 'host' | 'url'> { spaceId: string; hostId: string; link: string | null }
interface StoredMessage { id: string; sessionId: string; authorId: string; kind: LiveMessage['kind']; body: string; createdAt: string; answered?: boolean; hidden?: boolean }
interface State { sessions: StoredSession[]; messages: StoredMessage[]; settings: LiveSettings; cameraMinutes: number }

const KEY = 'ifc-demo-live-v1';
function sample(): State {
  return {
    sessions: [{ id: 'live-lounge', spaceId: LOUNGE_SPACE_ID, hostId: 'm-sam', kind: 'embed', provider: 'youtube', title: 'Friday Q&A: budgets and permits',
      description: 'Bring your questions about small-crew budgets, location permits and insurance.', status: 'live', startedAt: ago(18 * MIN), endedAt: null,
      link: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', replayUrl: null, resourceId: null }],
    messages: [
      { id: 'lm-1', sessionId: 'live-lounge', authorId: 'm-amara', kind: 'chat', body: 'Hi from Brooklyn!', createdAt: ago(15 * MIN) },
      { id: 'lm-2', sessionId: 'live-lounge', authorId: 'm-theo', kind: 'question', body: 'Do I need a permit for a two-person street shoot?', createdAt: ago(9 * MIN) },
    ],
    settings: DEFAULT_LIVE_SETTINGS,
    cameraMinutes: 0,
  };
}
function load(): State {
  try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function set(next: Partial<State>) { state = { ...state, ...next }; save(); }
export function resetDemoLive() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const liveOn = () => adminStore.isModuleOn('live');
const canSee = (v: Viewer, s: Space | undefined) => Boolean(s) && (s!.visibility === 'public' || s!.visibility === 'members' || isSuperAdmin(v) || v.spaceIds.includes(s!.id));
const canWatch = (v: Viewer) => Boolean(v.member) && liveOn() && accessFor(adminStore.moduleAccess('live'), v.member?.id ?? null, isSuperAdmin(v)) === 'full';
function canGoLive(v: Viewer, space: Space | undefined, camera = false): boolean {
  if (!v.member || v.member.isAi || !space || !liveOn()) return false;
  if (!camera || state.settings.cameraHosts === 'same_as_embedded') return canModerateInSpace(v, space);
  return state.settings.cameraHosts === 'moderators' ? canModerate(v) : isSuperAdmin(v);
}

function shape(v: Viewer, s: StoredSession): LiveSession | null {
  const space = spaceStore.byId(s.spaceId);
  if (!v.member || !liveOn() || !space || !canSee(v, space)) return null;
  const { spaceId: _s, hostId, link, ...rest } = s;
  return { ...rest, space: { id: space.id, name: space.name, slug: space.slug }, host: card(hostId), url: canWatch(v) ? link : null, replayUrl: canWatch(v) ? s.replayUrl : null };
}

export function liveAccess(claimed: Viewer, spaceId?: string): Promise<LiveAccess> {
  const v = trusted(claimed);
  const space = spaceId ? spaceStore.byId(spaceId) : undefined;
  return delay({
    watch: canWatch(v), goLive: canGoLive(v, space), goLiveCamera: canGoLive(v, space, true),
    cameraConnected: state.settings.cameraOn, cameraProvider: state.settings.cameraProvider, cameraMinutesLeft: Math.max(state.settings.monthlyMinuteCeiling - state.cameraMinutes, 0),
  });
}

/** Sessions live now in Spaces this member can see (for the "Live now" bar and the red rings). */
export function liveNow(claimed: Viewer): Promise<LiveSession[]> {
  const v = trusted(claimed);
  return delay(state.sessions.filter((s) => s.status === 'live').map((s) => shape(v, s)).filter((s): s is LiveSession => Boolean(s)));
}

export function spaceSessions(claimed: Viewer, spaceId: string): Promise<LiveSession[]> {
  const v = trusted(claimed);
  return delay(state.sessions.filter((s) => s.spaceId === spaceId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 10)
    .map((s) => shape(v, s)).filter((s): s is LiveSession => Boolean(s)));
}

/** A camera session's replay (a Stream video id). The preview records nothing, so there is none. */
export function liveReplay(_claimed: Viewer, _sessionId: string): Promise<string | null> {
  return delay(null);
}

export function getSession(claimed: Viewer, id: string): Promise<LiveSession | null> {
  const s = state.sessions.find((x) => x.id === id);
  return delay(s ? shape(trusted(claimed), s) : null);
}

export function startSession(claimed: Viewer, input: NewLiveSession): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const space = spaceStore.byId(input.spaceId);
  const camera = input.kind === 'camera';
  if (!v.member) return fail('Sign in to go live.');
  if (!canGoLive(v, space, camera)) return fail('Only the Super Admin, community moderators and this Space’s moderators can go live here.');
  const problems = liveSessionProblems(input);
  if (problems.length) return fail(...problems);
  if (state.sessions.some((s) => s.hostId === v.member!.id && s.status === 'live')) return fail('You’re already live. End that session first.');
  let kind: LiveSession['kind'] = 'camera';
  let provider: string | null = state.settings.cameraProvider;
  let link: string | null = null;
  if (camera) {
    if (!state.settings.cameraOn) return fail('Live from the camera isn’t connected yet.');
    if (state.cameraMinutes >= state.settings.monthlyMinuteCeiling) return fail('This month’s camera Live minutes are used up. Embedded Live still works.');
  } else {
    const info = liveEmbedFromUrl(input.link);
    if (!info || info.provider === 'soundcloud' || info.provider === 'spotify' || info.provider === 'bandcamp' || info.provider === 'file') {
      return fail('Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.');
    }
    kind = info.player === 'join' ? 'join' : 'embed';
    provider = info.provider;
    link = info.href;
  }
  const id = newId('live');
  set({ sessions: [{ id, spaceId: space!.id, hostId: v.member.id, kind, provider, title: input.title.trim(), description: input.description.trim(), status: 'live',
    startedAt: new Date().toISOString(), endedAt: null, link, replayUrl: null, resourceId: null }, ...state.sessions] });
  for (const memberId of membershipStore.membersOf(space!.id)) {
    if (memberId === v.member.id || store.byId(memberId)?.isAi) continue;
    if (!settingsFor(useSettingsStore.getState().byMember, memberId).notifications.live) continue;
    communityStore.addNotification({ memberId, kind: 'live_now', actorId: v.member.id, link: `/live/${id}` });
  }
  adminStore.log({ actorId: v.member.id, area: 'space', summary: `Went live in ${space!.name}: ${input.title.trim()}` });
  return ok(id);
}

export function endSession(claimed: Viewer, id: string, replayLink = ''): Promise<WriteResult<string | null>> {
  const v = trusted(claimed);
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return fail('That session isn’t here.');
  if (s.hostId !== v.member?.id && !canModerateInSpace(v, spaceStore.byId(s.spaceId))) return fail('Only the host or a moderator can end this session.');
  if (s.status === 'ended') return ok(s.resourceId);
  let replay: string | null = null;
  if (replayLink.trim()) {
    const info = liveEmbedFromUrl(replayLink);
    if (!info || info.player === 'join' || !['youtube', 'vimeo', 'facebook', 'twitch', 'streamyard'].includes(info.provider)) {
      return fail('A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.');
    }
    replay = info.href;
  } else if (s.kind === 'embed' && ['youtube', 'vimeo', 'facebook', 'twitch'].includes(s.provider ?? '')) replay = s.link;
  const minutes = Math.max(1, Math.ceil((Date.now() - new Date(s.startedAt).getTime()) / MIN));
  const resourceId = replay ? newId('res-replay') : null;
  set({
    sessions: state.sessions.map((x) => (x.id === id ? { ...x, status: 'ended', endedAt: new Date().toISOString(), replayUrl: replay, resourceId } : x)),
    cameraMinutes: state.cameraMinutes + (s.kind === 'camera' ? minutes : 0),
  });
  return ok(resourceId);
}

export function listLiveMessages(claimed: Viewer, sessionId: string): Promise<LiveMessage[]> {
  const v = trusted(claimed);
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s || !canWatch(v) || !canSee(v, spaceStore.byId(s.spaceId))) return delay([]);
  const mod = s.hostId === v.member?.id || canModerateInSpace(v, spaceStore.byId(s.spaceId));
  return delay(state.messages.filter((m) => m.sessionId === sessionId && (!m.hidden || mod))
    .map((m) => ({ id: m.id, author: card(m.authorId), kind: m.kind, body: m.body, createdAt: m.createdAt, answered: Boolean(m.answered), hidden: Boolean(m.hidden) })));
}

export function postLiveMessage(claimed: Viewer, sessionId: string, kind: LiveMessage['kind'], body: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const s = state.sessions.find((x) => x.id === sessionId);
  const words = body.trim();
  if (!v.member) return fail('Sign in to chat.');
  if (!s || !canWatch(v) || !canSee(v, spaceStore.byId(s.spaceId))) return fail('You can’t take part in this session.');
  if (s.status !== 'live') return fail('This session has ended.');
  if (!words) return fail('Write something first.');
  if (words.length > LIVE_LIMITS.message) return fail('Keep it to 500 characters.');
  if (state.messages.filter((m) => m.authorId === v.member!.id && Date.now() - new Date(m.createdAt).getTime() < MIN).length >= LIVE_LIMITS.perMinute) {
    return fail('Slow down a little: 10 messages a minute at most.');
  }
  const id = newId('lm');
  set({ messages: [...state.messages, { id, sessionId, authorId: v.member.id, kind, body: words, createdAt: new Date().toISOString() }] });
  return ok(id);
}

export function moderateLiveMessage(claimed: Viewer, messageId: string, action: 'answered' | 'unanswered' | 'hide' | 'show'): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const m = state.messages.find((x) => x.id === messageId);
  const s = m && state.sessions.find((x) => x.id === m.sessionId);
  if (!m || !s) return fail('That message isn’t here.');
  if (s.hostId !== v.member?.id && !canModerateInSpace(v, spaceStore.byId(s.spaceId))) return fail('Only the host or a moderator can do that.');
  const patch = action === 'answered' ? { answered: true } : action === 'unanswered' ? { answered: false } : action === 'hide' ? { hidden: true } : { hidden: false };
  set({ messages: state.messages.map((x) => (x.id === messageId ? { ...x, ...patch } : x)) });
  return ok(true);
}

export function liveUsage(claimed: Viewer): Promise<LiveUsage | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  const c = state.settings.monthlyMinuteCeiling;
  return delay({ settings: state.settings, minutesThisMonth: state.cameraMinutes, nearLimit: state.cameraMinutes >= (c * state.settings.warnAtPercent) / 100, atLimit: state.cameraMinutes >= c });
}

export function saveLiveSettings(claimed: Viewer, patch: Partial<LiveSettings>): Promise<WriteResult<LiveUsage>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin changes Live settings.');
  const next = { ...state.settings, ...patch };
  if (next.cameraProvider !== 'cloudflare_stream' && next.cameraProvider !== 'agora') return fail('Choose Cloudflare Stream Live or Agora.');
  if (!Number.isInteger(next.monthlyMinuteCeiling) || next.monthlyMinuteCeiling < 0 || next.monthlyMinuteCeiling > 10_000_000) return fail('The monthly ceiling must be a whole number of minutes.');
  if (!Number.isInteger(next.warnAtPercent) || next.warnAtPercent < 1 || next.warnAtPercent > 100) return fail('Warn at a percentage from 1 to 100.');
  if (next.replayRetentionDays !== null && (!Number.isInteger(next.replayRetentionDays) || next.replayRetentionDays < 7 || next.replayRetentionDays > 3650)) return fail('Keep replays for 7 to 3,650 days, or keep them all.');
  set({ settings: next });
  return liveUsage(v).then((u) => ({ ok: true as const, value: u! }));
}
