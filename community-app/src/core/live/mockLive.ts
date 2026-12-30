/**
 * DEMO Live (milestone 9b), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113140000_ai_guide_live.sql and supabase/tests/aiGuideLive.test.ts):
 *   - the Super Admin, community moderators and a Space's own moderators go live; never an AI account;
 *   - links come only from the fixed list (src/core/richtext/embeds.ts), rebuilt from the stream's id;
 *   - members see a session in Spaces they can see; only those with Live's tier get the link, the chat and questions;
 *   - Space members are told under "Live sessions in my Spaces"; on end the replay goes into that Space's library;
 *   - camera Live (Cloudflare Stream Live by default, Agora or Zoom) waits until it is switched on and stops at the monthly
 *     minute ceiling; with the Other provider, hosts paste any https link instead (supabase/migrations/
 *     20261114100000_more_live_providers.sql);
 *   - Meetings (group video) start when the Super Admin switches them on; hosts are those who can go live in the Space.
 * One sample session is live in the Lounge. Saved to this browser only; nothing is streamed and no one is on video.
 */
import { store } from '../api/store';
import { adminStore, spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import { communityStore } from '../api/communityStore';
import { buildViewer } from '../api/mockApi';
import { LOUNGE_SPACE_ID } from '../api/seed';
import { canModerate, canModerateInSpace, isSuperAdmin } from '../permissions';
import { memberAccess } from '../membership/memberAccess';
import { withLevelNames } from '../membership/levelWords';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { liveEmbedFromUrl } from '../richtext/embeds';
import { useLiveStatus } from './status';
import { saveLiveReplay } from '../community/mockCommunity';
import type { WriteResult } from '../profile/schema';
import type { Space, Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import {
  CALLS_OFF_NOTE, CAMERA_PROVIDERS, DEFAULT_LIVE_SETTINGS, LIVE_LIMITS, LIVE_VIEWERS_MAX, MEETING_CAP, PRIVATE_CALL_SPACE, liveSessionProblems, meetingProblems, otherLiveLink,
  type CallAccess, type CallKind, type LiveAccess, type LiveMessage, type LiveSession, type LiveSettings, type LiveUsage, type Meeting, type MeetingAccess,
  type NewLiveSession, type NewMeeting,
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

/** One live session as the LIVE badges need it (the same shape as the database's live_status()). */
export interface LiveStatusRow { id: string; spaceId: string; hostId: string; eventId: string | null; title: string; startedAt: string }
export type LiveChange = { kind: 'ended'; id: string } | { kind: 'changed' };
const listeners = new Set<(c: LiveChange) => void>();
const emit = (c: LiveChange) => { for (const l of listeners) l(c); };
interface StoredMessage { id: string; sessionId: string; authorId: string; kind: LiveMessage['kind']; body: string; createdAt: string; answered?: boolean; hidden?: boolean }
interface StoredMeeting extends Omit<Meeting, 'space' | 'host' | 'inCall' | 'privateFor'> { spaceId: string; hostId: string; privateFor?: [string, string] }
interface StoredSeat { meetingId: string; memberId: string; lastSeenAt: string; left: boolean }
interface State { sessions: StoredSession[]; messages: StoredMessage[]; settings: LiveSettings; cameraMinutes: number; meetings: StoredMeeting[]; seats: StoredSeat[] }

// v2: three sample sessions, so the preview shows LIVE on a member, an event and a Space (Joey, 2026-11-15).
const KEY = 'ifc-demo-live-v2';
function sample(): State {
  return {
    sessions: [{ id: 'live-lounge', spaceId: LOUNGE_SPACE_ID, hostId: 'm-sam', kind: 'embed', provider: 'youtube', title: 'Friday Q&A: budgets and permits',
      description: 'Bring your questions about small-crew budgets, location permits and insurance.', status: 'live', startedAt: ago(18 * MIN), endedAt: null,
      link: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', replayUrl: null, resourceId: null },
    { id: 'live-event-e1', spaceId: LOUNGE_SPACE_ID, hostId: 'm-maya', eventId: 'e1', kind: 'embed', provider: 'youtube', title: 'Shoot With What You Got: live warm-up',
      description: 'A short live warm-up before the phone cinematography workshop.', status: 'live', startedAt: ago(6 * MIN), endedAt: null,
      link: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', replayUrl: null, resourceId: null },
    { id: 'live-crew-call', spaceId: 'space-crew', hostId: 'm-amara', kind: 'join', provider: 'meet', title: 'Crew Call office hours',
      description: 'Drop in with crew questions: rates, call sheets and kit.', status: 'live', startedAt: ago(11 * MIN), endedAt: null,
      link: 'https://meet.google.com/abc-defg-hij', replayUrl: null, resourceId: null },
    // Ended yesterday: its replay, chat and questions are in the library (Joey, 2026-11-15).
    { id: 'live-ended-demo', spaceId: LOUNGE_SPACE_ID, hostId: 'm-maya', kind: 'embed', provider: 'youtube', title: 'Lighting on a budget',
      description: 'How to light a night exterior with two LED panels.', status: 'ended', startedAt: ago(26 * 60 * MIN), endedAt: ago((26 * 60 - 46) * MIN),
      link: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', replayUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', resourceId: 'r-live-demo' }],
    messages: [
      { id: 'lm-1', sessionId: 'live-lounge', authorId: 'm-amara', kind: 'chat', body: 'Hi from Brooklyn!', createdAt: ago(15 * MIN) },
      { id: 'lm-2', sessionId: 'live-lounge', authorId: 'm-theo', kind: 'question', body: 'Do I need a permit for a two-person street shoot?', createdAt: ago(9 * MIN) },
      { id: 'lm-e1', sessionId: 'live-ended-demo', authorId: 'm-sam', kind: 'chat', body: 'Watching from the shop in Jersey City.', createdAt: ago((26 * 60 - 3) * MIN) },
      { id: 'lm-e2', sessionId: 'live-ended-demo', authorId: 'm-amara', kind: 'question', body: 'Daylight or tungsten balance for the street lamps?', createdAt: ago((26 * 60 - 12) * MIN), answered: true },
      { id: 'lm-e3', sessionId: 'live-ended-demo', authorId: 'm-theo', kind: 'chat', body: 'The bounce card trick is great.', createdAt: ago((26 * 60 - 20) * MIN) },
      { id: 'lm-e4', sessionId: 'live-ended-demo', authorId: 'm-sam', kind: 'question', body: 'What battery do you run the panels on?', createdAt: ago((26 * 60 - 31) * MIN) },
      { id: 'lm-e5', sessionId: 'live-ended-demo', authorId: 'm-amara', kind: 'chat', body: 'Thanks Maya!', createdAt: ago((26 * 60 - 45) * MIN) },
    ],
    settings: DEFAULT_LIVE_SETTINGS,
    cameraMinutes: 0,
    meetings: [],
    seats: [],
  };
}
function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<State>;
      const base = sample();
      // The sample ended session (with its chat and questions) is added once to demos saved before it existed.
      const missing = saved.sessions && !saved.sessions.some((x) => x.id === 'live-ended-demo');
      return {
        ...base, ...saved, settings: { ...DEFAULT_LIVE_SETTINGS, ...saved.settings },
        ...(missing ? { sessions: [...saved.sessions!, ...base.sessions.filter((x) => x.id === 'live-ended-demo')], messages: [...(saved.messages ?? []), ...base.messages.filter((m) => m.sessionId === 'live-ended-demo')] } : {}),
      };
    }
  } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function set(next: Partial<State>) { state = { ...state, ...next }; save(); }
export function resetDemoLive() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } useLiveStatus.getState().clear(); emit({ kind: 'changed' }); }

/** The most people in one call, for the preview's group calls (messenger_group_calls), as Meetings use it. */
export const participantCap = () => state.settings.meetingParticipantCap;

const liveOn = () => adminStore.isModuleOn('live');
const canSee = (v: Viewer, s: Space | undefined) => Boolean(s) && (s!.visibility === 'public' || s!.visibility === 'members' || isSuperAdmin(v) || v.spaceIds.includes(s!.id));
const canWatch = (v: Viewer) => Boolean(v.member) && liveOn() && memberAccess(adminStore.moduleAccess('live'), v.member?.id ?? null, isSuperAdmin(v)) === 'full';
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
    cameraConnected: state.settings.cameraOn, cameraAtCap: false, cameraProvider: state.settings.cameraProvider, cameraMinutesLeft: Math.max(state.settings.monthlyMinuteCeiling - state.cameraMinutes, 0),
  });
}

/** Every live session this member may see, for the LIVE badges on avatars (as the database's live_status()). */
export function liveStatus(claimed: Viewer): Promise<LiveStatusRow[]> {
  const v = trusted(claimed);
  return delay(state.sessions.filter((s) => s.status === 'live' && shape(v, s))
    .map((s) => ({ id: s.id, spaceId: s.spaceId, hostId: s.hostId, eventId: s.eventId ?? null, title: s.title, startedAt: s.startedAt })));
}
/** The demo's stand-in for the database's realtime feed: told when a session starts or ends. */
export function onLiveChange(listener: (c: LiveChange) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** The host's "still live" signal. The preview streams nothing, so nothing expires. */
export function liveHeartbeat(_claimed: Viewer, sessionId: string): Promise<boolean> {
  return delay(state.sessions.some((s) => s.id === sessionId && s.status === 'live'));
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
  let mode = input.kind;
  if (mode === 'camera' && state.settings.cameraProvider === 'other') mode = 'other';
  const camera = mode !== 'link';
  if (!v.member) return fail('Sign in to go live.');
  if (!canGoLive(v, space, camera)) return fail('Only the Super Admin, community moderators and this Room’s moderators can go live here.');
  const problems = liveSessionProblems(input);
  if (problems.length) return fail(...problems);
  if (state.sessions.some((s) => s.hostId === v.member!.id && s.status === 'live')) return fail('You’re already live. End that session first.');
  let kind: LiveSession['kind'] = 'camera';
  let provider: string | null = state.settings.cameraProvider;
  let link: string | null = null;
  if (mode === 'other') {
    if (!state.settings.cameraOn || state.settings.cameraProvider !== 'other') return fail('Live from another link isn’t switched on.');
    const known = liveEmbedFromUrl(input.link);
    const knownOk = known && !['soundcloud', 'spotify', 'bandcamp', 'file'].includes(known.provider);
    const other = knownOk ? null : otherLiveLink(input.link);
    if (!knownOk && !other) return fail('Paste an https link to the stream or meeting.');
    kind = knownOk ? (known.player === 'join' ? 'join' : 'embed') : other!.kind;
    provider = knownOk ? known.provider : other!.provider;
    link = knownOk ? known.href : other!.url;
  } else if (camera) {
    if (!state.settings.cameraOn) return fail('Live from the camera isn’t connected yet. Go live with a stream or meeting link instead.');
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
  emit({ kind: 'changed' });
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
  // Every ended Live goes into the library with its replay, chat and questions (Joey, 2026-11-15).
  const visible = state.messages.filter((m) => m.sessionId === id && !m.hidden);
  const chats = visible.filter((m) => m.kind === 'chat').length;
  const questions = visible.length - chats;
  const day = new Date(s.startedAt).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
  const resourceId = saveLiveReplay({
    sessionId: id, title: s.title, spaceId: s.spaceId,
    description: [s.description.trim(), `Live on ${day}, ${minutes} min. ${chats} chat ${chats === 1 ? 'message' : 'messages'} and ${questions} ${questions === 1 ? 'question' : 'questions'}, kept with the replay.`].filter(Boolean).join('\n\n'),
  });
  set({
    sessions: state.sessions.map((x) => (x.id === id ? { ...x, status: 'ended', endedAt: new Date().toISOString(), replayUrl: replay, resourceId } : x)),
    cameraMinutes: state.cameraMinutes + (s.kind === 'camera' ? minutes : 0),
  });
  emit({ kind: 'ended', id });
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
  return delay({
    settings: state.settings, minutesThisMonth: state.cameraMinutes, nearLimit: state.cameraMinutes >= (c * state.settings.warnAtPercent) / 100, atLimit: state.cameraMinutes >= c,
    // The preview sends no video, so Realtime's estimate stays at 0.
    realtimeGbThisMonth: 0, realtimeOn: adminStore.isModuleOn('realtime_video'), realtimeNearCap: false, realtimeAtCap: false,
    liveGbThisMonth: 0, otherGbThisMonth: 0, liveNearCap: false, liveAtCap: false,
  });
}

export function saveLiveSettings(claimed: Viewer, patch: Partial<LiveSettings>): Promise<WriteResult<LiveUsage>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin changes Live settings.');
  const next = { ...state.settings, ...patch };
  if (!CAMERA_PROVIDERS.includes(next.cameraProvider)) return fail('Choose Cloudflare Stream Live, Cloudflare Realtime, Agora, Zoom or Other.');
  if (!Number.isInteger(next.meetingParticipantCap) || next.meetingParticipantCap < MEETING_CAP.min || next.meetingParticipantCap > MEETING_CAP.max) return fail('A meeting holds 2 to 200 people.');
  if (!Number.isInteger(next.monthlyMinuteCeiling) || next.monthlyMinuteCeiling < 0 || next.monthlyMinuteCeiling > 10_000_000) return fail('The monthly ceiling must be a whole number of minutes.');
  if (!Number.isInteger(next.warnAtPercent) || next.warnAtPercent < 1 || next.warnAtPercent > 100) return fail('Warn at a percentage from 1 to 100.');
  if (next.replayRetentionDays !== null && (!Number.isInteger(next.replayRetentionDays) || next.replayRetentionDays < 7 || next.replayRetentionDays > 3650)) return fail('Keep replays for 7 to 3,650 days, or keep them all.');
  if (next.meetingProvider !== 'zoom' && next.meetingProvider !== 'cloudflare_realtime') return fail('Choose Zoom or Cloudflare Realtime for meetings.');
  if (!Number.isFinite(next.realtimeMonthlyGbCap) || next.realtimeMonthlyGbCap < 0 || next.realtimeMonthlyGbCap > 1_000) return fail('The monthly video cap is 0 to 1,000 GB, the free amount.');
  if (!Number.isInteger(next.realtimeWarnPercent) || next.realtimeWarnPercent < 1 || next.realtimeWarnPercent > 100) return fail('Warn at a percentage from 1 to 100.');
  if (!Number.isFinite(next.liveMonthlyGbCap) || next.liveMonthlyGbCap < 0) return fail('Live’s monthly limit is 0 GB or more.');
  if (!Number.isInteger(next.liveViewerLimit) || next.liveViewerLimit < 1 || next.liveViewerLimit > LIVE_VIEWERS_MAX) return fail('A Live session holds 1 to 500 people watching.');
  // Live's limit is a part of the shared cap, never more than it.
  next.liveMonthlyGbCap = Math.min(next.liveMonthlyGbCap, next.realtimeMonthlyGbCap);
  set({ settings: next });
  return liveUsage(v).then((u) => ({ ok: true as const, value: u! }));
}

// Meetings ------------------------------------------------------------------------------------------------------------

const SEAT_FRESH_MS = 35 * MIN;
const meetingsOn = () => liveOn() && state.settings.meetingsOn;
const seesMeetings = (v: Viewer, space: Space | undefined) => Boolean(v.member) && !v.member!.isAi && liveOn() && canSee(v, space);
const canHostMeeting = (v: Viewer, space: Space | undefined) => meetingsOn() && canGoLive(v, space);
const inCall = (meetingId: string) => state.seats.filter((x) => x.meetingId === meetingId && !x.left && Date.now() - new Date(x.lastSeenAt).getTime() < SEAT_FRESH_MS).length;
function shapeMeeting(v: Viewer, m: StoredMeeting): Meeting | null {
  if (m.privateFor) {
    // A private call from Messages: only its two members see it.
    if (!v.member || !liveOn() || !m.privateFor.includes(v.member.id)) return null;
    const { spaceId: _s, hostId, privateFor, ...rest } = m;
    return { ...rest, space: { ...PRIVATE_CALL_SPACE }, host: card(hostId), inCall: m.status === 'live' ? inCall(m.id) : 0, privateFor: [...privateFor] };
  }
  const space = spaceStore.byId(m.spaceId);
  if (!space || !seesMeetings(v, space)) return null;
  const { spaceId: _s, hostId, ...rest } = m;
  return { ...rest, space: { id: space.id, name: space.name, slug: space.slug }, host: card(hostId), inCall: m.status === 'live' ? inCall(m.id) : 0 };
}
const mayRun = (v: Viewer, m: StoredMeeting) => m.privateFor
  ? Boolean(v.member && m.privateFor.includes(v.member.id))
  : m.hostId === v.member?.id || canModerateInSpace(v, spaceStore.byId(m.spaceId));

export function meetingAccess(claimed: Viewer, spaceId?: string): Promise<MeetingAccess> {
  const v = trusted(claimed);
  const space = spaceId ? spaceStore.byId(spaceId) : undefined;
  const realtime = state.settings.meetingProvider === 'cloudflare_realtime' && adminStore.isModuleOn('realtime_video');
  return delay({ meetingsOn: meetingsOn(), canHost: canHostMeeting(v, space), participantCap: state.settings.meetingParticipantCap, canJoinTier: canWatch(v), provider: realtime ? 'cloudflare_realtime' : 'zoom' });
}

export function spaceMeetings(claimed: Viewer, spaceId: string): Promise<Meeting[]> {
  const v = trusted(claimed);
  return delay(state.meetings.filter((m) => m.spaceId === spaceId && m.status !== 'ended').sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((m) => shapeMeeting(v, m)).filter((m): m is Meeting => Boolean(m)));
}

export function getMeeting(claimed: Viewer, id: string): Promise<Meeting | null> {
  const m = state.meetings.find((x) => x.id === id);
  return delay(m ? shapeMeeting(trusted(claimed), m) : null);
}

export function scheduleMeeting(claimed: Viewer, input: NewMeeting): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const space = spaceStore.byId(input.spaceId);
  if (!v.member) return fail('Sign in first.');
  if (!meetingsOn()) return fail('Meetings aren’t switched on.');
  if (!canHostMeeting(v, space)) return fail('Only the Super Admin, community moderators and this Room’s moderators can start meetings here.');
  const problems = meetingProblems(input);
  if (problems.length) return fail(...problems);
  const now = input.startsAt === null;
  const id = newId('meeting');
  const at = new Date().toISOString();
  set({ meetings: [...state.meetings, { id, spaceId: space!.id, hostId: v.member.id, title: input.title.trim(), description: input.description, startsAt: input.startsAt ?? at,
    status: now ? 'live' : 'scheduled', startedAt: now ? at : null, endedAt: null }] });
  adminStore.log({ actorId: v.member.id, area: 'space', summary: `${now ? 'Started' : 'Scheduled'} a meeting in ${space!.name}: ${input.title.trim()}` });
  return ok(id);
}

export function startMeeting(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const m = state.meetings.find((x) => x.id === id);
  if (!m) return fail('That meeting isn’t here.');
  if (!mayRun(v, m)) return fail('Only the host or a moderator can start this meeting.');
  if (!meetingsOn()) return fail('Meetings aren’t switched on.');
  if (m.status === 'scheduled') set({ meetings: state.meetings.map((x) => (x.id === id ? { ...x, status: 'live', startedAt: new Date().toISOString() } : x)) });
  return ok(true);
}

export function endMeeting(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const m = state.meetings.find((x) => x.id === id);
  if (!m) return fail('That meeting isn’t here.');
  if (!mayRun(v, m)) return fail('Only the host or a moderator can end this meeting.');
  const at = new Date().toISOString();
  set({
    meetings: state.meetings.map((x) => (x.id === id && x.status !== 'ended' ? { ...x, status: 'ended', endedAt: at, startedAt: x.startedAt ?? at } : x)),
    seats: state.seats.map((x) => (x.meetingId === id ? { ...x, left: true } : x)),
  });
  return ok(true);
}

/** The preview's stand-in for public.meeting_join: who may join, and the participant cap. Nothing is streamed. */
export function joinMeetingDemo(claimed: Viewer, id: string): Promise<WriteResult<'host' | 'participant'>> {
  const v = trusted(claimed);
  const m = state.meetings.find((x) => x.id === id);
  const space = m && spaceStore.byId(m.spaceId);
  const seen = m?.privateFor ? mayRun(v, m) : canSee(v, space);
  if (!v.member || v.member.isAi || !m || m.status !== 'live' || !meetingsOn() || !seen || !(canWatch(v) || mayRun(v, m))) return fail('You can’t join this meeting.');
  const mine = state.seats.find((x) => x.meetingId === id && x.memberId === v.member!.id);
  if ((!mine || mine.left) && inCall(id) >= state.settings.meetingParticipantCap) return fail(`This meeting is full (${state.settings.meetingParticipantCap} people at most).`);
  const seat = { meetingId: id, memberId: v.member.id, lastSeenAt: new Date().toISOString(), left: false };
  set({ seats: [...state.seats.filter((x) => !(x.meetingId === id && x.memberId === v.member!.id)), seat] });
  return ok(m.hostId === v.member.id ? 'host' : 'participant');
}

export function leaveMeeting(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  set({ seats: state.seats.map((x) => (x.meetingId === id && x.memberId === v.member?.id ? { ...x, left: true } : x)) });
  return ok(true);
}

// Private calls from Messages (Studio, Joey 2026-11-15) -------------------------------------------------------------

/** Whether calls are switched on (Meetings, in Admin, Live) and whether this member may start one. */
export function callAccess(claimed: Viewer): Promise<CallAccess> {
  const v = trusted(claimed);
  const on = meetingsOn();
  return delay({ on, canCall: on && Boolean(v.member) && !v.member!.isAi && canWatch(v) });
}

/**
 * Start a private call with one member: a live meeting only the two of you can see and join. Nothing is streamed in the
 * preview. The chat checks that you may write to them; the invite goes through sendMessage, which checks again.
 */
export function startPrivateCall(claimed: Viewer, memberId: string, kind: CallKind): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in first.');
  if (!meetingsOn()) return fail(CALLS_OFF_NOTE);
  if (v.member.isAi || !canWatch(v)) return fail(withLevelNames('Calls are part of Collective+ Emerging and up.'));
  const other = store.byId(memberId);
  if (!other || other.isAi || other.id === v.member.id) return fail('You can’t call this member.');
  const at = new Date().toISOString();
  const id = newId('call');
  const title = `${kind === 'voice' ? 'Call' : 'Video call'}: ${v.member.displayName} and ${other.displayName}`.slice(0, LIVE_LIMITS.title);
  set({ meetings: [...state.meetings, { id, spaceId: '', hostId: v.member.id, title, description: '', startsAt: at, status: 'live', startedAt: at, endedAt: null, privateFor: [v.member.id, other.id] }] });
  return ok(id);
}
