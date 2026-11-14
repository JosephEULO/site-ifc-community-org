/**
 * DEMO community features II (milestone 9), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113130000_community_features_two.sql and supabase/tests/communityTwo.test.ts):
 *   - direct messages keep "Who can message me", blocks and limits; anyone may answer someone who wrote first;
 *   - the Lounge chat is for everyone signed in; moderators hide messages; a report shows only the reported words;
 *   - projects take join requests the owner answers;
 *   - Filmmaker tier and up post casting calls and jobs, Talent tier and up apply to casting calls, every member to jobs;
 *     applications show only to the applicant and the poster;
 *   - Rough Cuts start at Filmmaker and list at once; Screening room films wait for a moderator; one vote each.
 * The few messages, calls, jobs and films already here are sample data. Saved to this browser only; nothing is sent.
 */
import { store } from '../api/store';
import { projectStore } from '../api/projectStore';
import { adminStore, spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import { communityStore } from '../api/communityStore';
import { trashedStore } from '../api/trashedStore';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import { tierFor, tierRank } from '../membership/tiers';
import { accessFor, type TieredModuleId, type TierId } from '../membership/moduleAccess';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { embedFromUrl } from '../richtext/embeds';
import { guideByProfile, guideCard, guideChatOpen } from '../guide/mockGuideState';
import type { WriteResult } from '../profile/schema';
import type { Member, NotificationKind, Viewer } from '../types';
import {
  MESSAGE_LIMITS, type Application, type ApplicationStatus, type CastingCall, type ChatReportItem, type Conversation, type DirectMessage,
  type Film, type FilmFeedback, type FilmKind, type Job, type JoinRequest, type LoungeMessage, type MemberCard, type NewCastingCall, type NewFilm,
  type NewJob, type ProjectDetail, type TeamMember,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const MIN = 60_000;
const DAY = 86_400_000;
const now = () => new Date().toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (m: Member): MemberCard => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar });
const cardOf = (id: string | null | undefined): MemberCard | null => { const m = id ? store.byId(id) : undefined; return m ? card(m) : null; };
const active = (id: string | null | undefined) => { const m = id ? store.byId(id) : undefined; return Boolean(m && !m.deletedAt && !trashedStore.has('member', m.id)); };
const tierOf = (v: Viewer): TierId => (v.member ? tierFor(v.member.id).id : 'community');
const meets = (v: Viewer, t: TierId) => Boolean(v.member) && (isSuperAdmin(v) || tierRank(tierOf(v)) >= tierRank(t));
const access = (v: Viewer, m: TieredModuleId) => accessFor(adminStore.moduleAccess(m), v.member?.id ?? null, isSuperAdmin(v));
const pairKey = (a: string, b: string) => [a, b].sort().join(':');

interface StoredConversation { id: string; pair: [string, string]; createdAt: string; lastMessageAt: string; read: Record<string, string | null>; archived: Record<string, boolean> }
interface StoredMessage { id: string; conversationId: string; senderId: string; body: string; createdAt: string; hidden?: boolean }
interface StoredLounge { id: string; authorId: string; body: string; createdAt: string; hidden?: boolean }
interface StoredReport { id: string; loungeMessageId: string | null; directMessageId: string | null; reporterId: string; authorId: string; body: string; reason: string; note: string; createdAt: string; status: 'open' | 'dismissed' | 'actioned' }
interface StoredTeam { projectId: string; memberId: string; role: string; joinedAt: string }
interface StoredRequest { id: string; projectId: string; requesterId: string; role: string; message: string; status: JoinRequest['status']; createdAt: string }
interface StoredCall extends Omit<CastingCall, 'postedBy'> { postedById: string }
interface StoredJob extends Omit<Job, 'postedBy'> { postedById: string }
interface StoredApplication extends Omit<Application, 'applicant'> { applicantId: string }
interface StoredFilm extends Omit<Film, 'owner' | 'votes' | 'votedByMe' | 'awards'> { ownerId: string }
interface StoredFeedback { id: string; filmId: string; authorId: string; body: string; atSeconds: number | null; createdAt: string; hidden?: boolean }

interface State {
  conversations: StoredConversation[];
  messages: StoredMessage[];
  blocks: { blocker: string; blocked: string }[];
  lounge: StoredLounge[];
  reports: StoredReport[];
  team: StoredTeam[];
  requests: StoredRequest[];
  calls: StoredCall[];
  jobs: StoredJob[];
  applications: StoredApplication[];
  films: StoredFilm[];
  feedback: StoredFeedback[];
  votes: { filmId: string; memberId: string }[];
  awards: { id: string; filmId: string; title: string }[];
}

const KEY = 'ifc-demo-collab-v1';
const REEL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

function sample(): State {
  const project = projectStore.all().find((p) => p.kind === 'Project');
  const challenge = projectStore.all().find((p) => p.kind === 'Challenge');
  const conv: StoredConversation = { id: 'conv-theo-maya', pair: ['m-maya', 'm-theo'], createdAt: ago(2 * DAY), lastMessageAt: ago(40 * MIN), read: { 'm-maya': ago(DAY), 'm-theo': ago(40 * MIN) }, archived: {} };
  return {
    conversations: [conv],
    messages: [
      { id: 'dm-1', conversationId: conv.id, senderId: 'm-maya', body: 'Hi Theo, I saw your reel in Actors & Crew. Are you free the weekend of the 21st?', createdAt: ago(2 * DAY) },
      { id: 'dm-2', conversationId: conv.id, senderId: 'm-theo', body: 'Hi Maya! I am. What is the project?', createdAt: ago(DAY + 30 * MIN) },
      { id: 'dm-3', conversationId: conv.id, senderId: 'm-theo', body: 'Send me the sides whenever you’re ready.', createdAt: ago(40 * MIN) },
    ],
    blocks: [],
    lounge: [
      { id: 'lg-1', authorId: 'm-amara', body: 'Morning, everyone. Anyone shooting this weekend?', createdAt: ago(90 * MIN) },
      { id: 'lg-2', authorId: 'm-luis', body: 'Night exteriors in Elizabeth on Saturday. Could use one more grip.', createdAt: ago(80 * MIN) },
      { id: 'lg-3', authorId: 'm-june', body: 'The sound workshop on Thursday was so good. Thank you, Sam!', createdAt: ago(25 * MIN) },
    ],
    reports: [],
    team: project ? [{ projectId: project.id, memberId: 'm-luis', role: 'Gaffer', joinedAt: ago(5 * DAY) }] : [],
    requests: [],
    calls: [
      { id: 'cc-marisol', projectId: project?.id ?? null, title: project ? `${project.title}: lead role` : 'Lead role in a short', roleName: 'Marisol, 30s', description: 'A tired toll collector on the night shift who notices the same car three nights running. Spanish a plus.', paid: true, pay: '$200 a day', shootDates: 'Two nights in early December', location: 'Elizabeth, NJ', remote: false, applyBy: new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10), status: 'open', postedById: project?.ownerId ?? 'm-joseph', createdAt: ago(3 * DAY) },
      { id: 'cc-voice', projectId: null, title: 'Narrator for a documentary short', roleName: 'Narrator (any gender)', description: 'Warm, unhurried voice for a 12-minute documentary about a Newark jazz club. Record from a home studio.', paid: false, pay: '', shootDates: 'Flexible', location: '', remote: true, applyBy: null, status: 'open', postedById: 'm-rosa', createdAt: ago(DAY) },
    ],
    jobs: [
      { id: 'job-gaffer', title: 'Gaffer for a 3-day short', kind: 'gig', department: 'Lighting & Grip', rate: '$400/day', dates: 'Dec 5 to 7', location: 'Elizabeth, NJ', remote: false, description: 'Night exteriors with a small kit. Generator on set. Must be comfortable with LED tubes and a 600d.', applyBy: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-joseph', createdAt: ago(2 * DAY) },
      { id: 'job-editor', title: 'Editor for a music video', kind: 'crew_call', department: 'Post', rate: '$750 flat', dates: 'Two weeks in January', location: 'Brooklyn, NY', remote: true, description: 'Premiere or Resolve. Footage is ready; we need a first cut in a week.', applyBy: null, status: 'open', postedById: 'm-rosa', createdAt: ago(5 * DAY) },
    ],
    applications: [],
    films: [
      { id: 'film-late-shift', kind: 'screening', ownerId: 'm-amara', title: 'Late Shift', logline: 'A diner waitress has one night to decide whether to leave town.', videoUrl: REEL, runtimeMinutes: 11, credits: 'Written and directed by Amara Lin', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(9 * DAY), listedAt: ago(8 * DAY) },
      { id: 'film-ferry', kind: 'screening', ownerId: 'm-dev', title: 'Last Ferry', logline: 'Two strangers miss the last ferry to Staten Island and talk until dawn.', videoUrl: REEL, runtimeMinutes: 14, credits: 'Directed by Dev Patel-Rios', feedbackWanted: '', audience: 'members', challengeId: challenge?.id ?? null, status: 'listed', reviewNote: null, createdAt: ago(6 * DAY), listedAt: ago(5 * DAY) },
      // Four finished films for the Screening room (Joey, 2026-11-14): Blender Foundation open movies, free to show
      // with credit under Creative Commons Attribution, shared as sample entries.
      { id: 'film-sintel', kind: 'screening', ownerId: 'm-joseph', title: 'Sintel', logline: 'A young woman searches a harsh world for the baby dragon she raised and lost.', videoUrl: 'https://www.youtube.com/watch?v=eRsGyueVLvQ', runtimeMinutes: 15, credits: 'Directed by Colin Levy. A Blender Foundation open movie (2010), licensed CC BY 3.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(4 * DAY), listedAt: ago(4 * DAY) },
      { id: 'film-tears-of-steel', kind: 'screening', ownerId: 'm-joseph', title: 'Tears of Steel', logline: 'In a future Amsterdam, a group of scientists try to save the world by reliving one painful breakup.', videoUrl: 'https://www.youtube.com/watch?v=R6MlUcmOul8', runtimeMinutes: 12, credits: 'Directed by Ian Hubert. A Blender Foundation open movie (2012), licensed CC BY 3.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(3 * DAY), listedAt: ago(3 * DAY) },
      { id: 'film-cosmos-laundromat', kind: 'screening', ownerId: 'm-joseph', title: 'Cosmos Laundromat', logline: 'A suicidal sheep on a desolate island meets a salesman who offers him the gift of a lifetime.', videoUrl: 'https://www.youtube.com/watch?v=Y-rmzh0PI3c', runtimeMinutes: 12, credits: 'Directed by Mathieu Auvray. A Blender Institute open movie (2015), licensed CC BY 4.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(2 * DAY), listedAt: ago(2 * DAY) },
      { id: 'film-spring', kind: 'screening', ownerId: 'm-joseph', title: 'Spring', logline: 'A shepherd girl and her dog face ancient spirits to bring back the cycle of life.', videoUrl: 'https://www.youtube.com/watch?v=WhWc3b3KhnY', runtimeMinutes: 8, credits: 'Directed by Andy Goralczyk. A Blender Animation Studio open movie (2019), licensed CC BY 4.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(DAY), listedAt: ago(DAY) },
      { id: 'film-pending', kind: 'screening', ownerId: 'm-june', title: 'Signal', logline: 'A radio host gets a call from herself, twenty years older.', videoUrl: REEL, runtimeMinutes: 9, credits: 'June Park', feedbackWanted: '', audience: 'members', challengeId: null, status: 'pending', reviewNote: null, createdAt: ago(DAY), listedAt: null },
      { id: 'film-rough', kind: 'rough_cut', ownerId: 'm-rosa', title: 'Night Market (rough cut)', logline: 'A street vendor’s last night before the market closes for good.', videoUrl: REEL, runtimeMinutes: 18, credits: 'Rosa Delgado', feedbackWanted: 'Does the middle drag? Is the ending clear?', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(2 * DAY), listedAt: ago(2 * DAY) },
    ],
    feedback: [
      { id: 'fb-1', filmId: 'film-rough', authorId: 'm-theo', body: 'The market scenes are lovely. The middle could lose a minute.', atSeconds: 512, createdAt: ago(DAY) },
      { id: 'fb-2', filmId: 'film-late-shift', authorId: 'm-maya', body: 'That last shot! Beautiful work.', atSeconds: null, createdAt: ago(3 * DAY) },
    ],
    votes: [{ filmId: 'film-late-shift', memberId: 'm-theo' }, { filmId: 'film-late-shift', memberId: 'm-maya' }, { filmId: 'film-ferry', memberId: 'm-rosa' }],
    awards: [{ id: 'aw-1', filmId: 'film-late-shift', title: 'Staff pick, November' }],
  };
}

function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const fresh = sample();
      const saved = JSON.parse(raw) as Partial<State>;
      // Sample films added later still show for someone whose browser saved the earlier list.
      const films = saved.films ? [...saved.films, ...fresh.films.filter((f) => !saved.films!.some((x) => x.id === f.id))] : fresh.films;
      return { ...fresh, ...saved, films };
    }
  } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function set(next: Partial<State>) { state = { ...state, ...next }; save(); }

export function resetDemoCollab() {
  state = sample();
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

function wantsNotice(memberId: string, kind: NotificationKind): boolean {
  const n = settingsFor(useSettingsStore.getState().byMember, memberId).notifications;
  if (kind === 'message') return n.messages;
  if (kind === 'film_feedback') return n.comments;
  return true;
}
function notify(memberId: string | null | undefined, kind: NotificationKind, actorId: string | undefined, link: string, detail?: string) {
  if (!memberId || memberId === actorId || !active(memberId) || !wantsNotice(memberId, kind)) return;
  communityStore.addNotification({ memberId, kind, actorId, link, ...(detail ? { detail } : {}) });
}

// Direct messages ---------------------------------------------------------------------------------------------

const blockedBetween = (a: string, b: string) => state.blocks.some((x) => (x.blocker === a && x.blocked === b) || (x.blocker === b && x.blocked === a));
const sharesSpace = (a: string, b: string) => membershipStore.spacesOf(a).some((s) => s !== 'space-collective' && spaceStore.byId(s)?.slug !== 'lounge' && membershipStore.has(b, s));

function canMessageAs(actor: string | null, target: string): boolean {
  if (!actor || actor === target || !active(actor) || !active(target)) return false;
  if (store.byId(target)?.isAi || blockedBetween(actor, target)) return false;
  const conv = state.conversations.find((c) => c.id && pairKey(...c.pair) === pairKey(actor, target));
  if (conv && state.messages.some((m) => m.conversationId === conv.id && m.senderId === target)) return true;
  const who = settingsFor(useSettingsStore.getState().byMember, target).privacy.whoCanMessage;
  return who === 'everyone' ? true : who === 'nobody' ? false : sharesSpace(actor, target);
}

export function messageAccess(claimed: Viewer): { canUse: boolean } {
  const v = trusted(claimed);
  return { canUse: Boolean(v.member) && access(v, 'messages') === 'full' };
}

export function canMessage(claimed: Viewer, memberId: string): Promise<boolean> {
  const v = trusted(claimed);
  return delay(messageAccess(v).canUse && canMessageAs(v.member?.id ?? null, memberId));
}

function toConversation(c: StoredConversation, me: string): Conversation | null {
  const otherId = c.pair.find((x) => x !== me)!;
  const other = store.byId(otherId);
  // A conversation with an AI guide (custom guides): guides aren't in the member store.
  const guide = other ? null : guideCard(otherId);
  if ((!other && !guide) || trashedStore.has('member', otherId) || blockedBetween(me, otherId)) return null;
  const visible = state.messages.filter((m) => m.conversationId === c.id && !m.hidden);
  const last = visible[visible.length - 1];
  const read = c.read[me];
  return {
    id: c.id, member: other ? card(other) : guide!, lastBody: last?.body ?? null, lastFromMe: last?.senderId === me, lastMessageAt: c.lastMessageAt,
    unread: visible.filter((m) => m.senderId !== me && (!read || m.createdAt > read)).length, archived: Boolean(c.archived[me]),
    canReply: guide ? guideChatOpen(otherId) : canMessageAs(me, otherId),
  };
}

/** Messages the member sent to any guide today (the daily limit counts them). */
export function guideChatsToday(me: string): number {
  const start = new Date(new Date().toDateString()).toISOString();
  const withGuides = new Set(state.conversations.filter((c) => c.pair.includes(me) && c.pair.some((x) => x !== me && guideByProfile(x))).map((c) => c.id));
  return state.messages.filter((m) => m.senderId === me && withGuides.has(m.conversationId) && m.createdAt >= start).length;
}

/** A member's message to a guide and the guide's answer (the demo guide's answer is fixed). Returns the conversation. */
export function appendGuideChat(me: string, guideProfileId: string, words: string, reply: string): string {
  let conv = state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, guideProfileId));
  let conversations = state.conversations;
  if (!conv) {
    conv = { id: newId('conv'), pair: [me, guideProfileId], createdAt: now(), lastMessageAt: now(), read: {}, archived: {} };
    conversations = [...conversations, conv];
  }
  const at = now();
  const later = new Date(Date.parse(at) + 1).toISOString();
  const updated: StoredConversation = { ...conv, lastMessageAt: later, read: { ...conv.read, [me]: later, [guideProfileId]: later }, archived: {} };
  set({
    conversations: conversations.map((c) => (c.id === conv!.id ? updated : c)),
    messages: [...state.messages, { id: newId('dm'), conversationId: conv.id, senderId: me, body: words, createdAt: at }, { id: newId('dm'), conversationId: conv.id, senderId: guideProfileId, body: reply, createdAt: later }],
  });
  return conv.id;
}

export function listConversations(claimed: Viewer, includeArchived = false): Promise<Conversation[]> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return delay([]);
  return delay(state.conversations.filter((c) => c.pair.includes(me)).map((c) => toConversation(c, me)).filter((c): c is Conversation => Boolean(c) && (includeArchived || !c!.archived))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)));
}

export function unreadMessageCount(claimed: Viewer): Promise<number> {
  return listConversations(claimed).then((cs) => cs.reduce((n, c) => n + c.unread, 0));
}

export function getConversation(claimed: Viewer, id: string): Promise<{ conversation: Conversation; messages: DirectMessage[] } | null> {
  const v = trusted(claimed);
  const me = v.member?.id;
  const c = state.conversations.find((x) => x.id === id);
  if (!me || !c || !c.pair.includes(me)) return delay(null);
  const conversation = toConversation(c, me);
  if (!conversation) return delay(null);
  return delay({ conversation, messages: state.messages.filter((m) => m.conversationId === id && !m.hidden).map((m) => ({ id: m.id, senderId: m.senderId, body: m.body, createdAt: m.createdAt })) });
}

/** The conversation you already have with someone, if any (to open it from their profile). */
export function conversationWith(claimed: Viewer, memberId: string): Promise<string | null> {
  const me = trusted(claimed).member?.id;
  if (!me) return delay(null);
  return delay(state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, memberId))?.id ?? null);
}

export function sendMessage(claimed: Viewer, memberId: string, body: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to send messages.');
  if (access(v, 'messages') !== 'full') return fail('Messages aren’t part of your membership.');
  if (memberId === me) return fail('You can’t message yourself.');
  const words = body.trim();
  if (!words) return fail('Write a message first.');
  if (words.length > MESSAGE_LIMITS.body) return fail('Keep a message to 2,000 characters.');
  if (!canMessageAs(me, memberId)) return fail('This member isn’t taking messages from you.');
  if (state.messages.filter((m) => m.senderId === me && Date.parse(m.createdAt) > Date.now() - 10 * MIN).length >= MESSAGE_LIMITS.perTenMinutes) {
    return fail('You’re sending messages very fast. Wait a few minutes and try again.');
  }
  let conv = state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, memberId));
  let conversations = state.conversations;
  const isNew = !conv;
  if (!conv) {
    const startedToday = state.conversations.filter((c) => c.pair.includes(me) && Date.parse(c.createdAt) > Date.now() - DAY
      && state.messages.find((m) => m.conversationId === c.id)?.senderId === me).length;
    if (startedToday >= MESSAGE_LIMITS.newPerDay) return fail('You’ve started 20 conversations today. Try again tomorrow.');
    conv = { id: newId('conv'), pair: [me, memberId], createdAt: now(), lastMessageAt: now(), read: { [me]: now(), [memberId]: null }, archived: {} };
    conversations = [...conversations, conv];
  }
  const theirRead = conv.read[memberId];
  const earlierUnread = state.messages.some((m) => m.conversationId === conv!.id && m.senderId === me && !m.hidden && (!theirRead || m.createdAt > theirRead));
  const at = now();
  const updated: StoredConversation = { ...conv, lastMessageAt: at, read: { ...conv.read, [me]: at }, archived: {} };
  set({ conversations: conversations.map((c) => (c.id === conv!.id ? updated : c)), messages: [...state.messages, { id: newId('dm'), conversationId: conv.id, senderId: me, body: words, createdAt: at }] });
  if (isNew || !earlierUnread) notify(memberId, 'message', me, `/messages/${conv.id}`);
  return ok(conv.id);
}

export function markConversationRead(claimed: Viewer, id: string): Promise<void> {
  const me = trusted(claimed).member?.id;
  if (me) {
    set({ conversations: state.conversations.map((c) => (c.id === id && c.pair.includes(me) ? { ...c, read: { ...c.read, [me]: now() } } : c)) });
    communityStore.updateNotifications((n) => n.memberId === me && n.kind === 'message' && !n.readAt && n.link === `/messages/${id}`, (n) => ({ ...n, readAt: now() }));
  }
  return delay(undefined);
}

export function archiveConversation(claimed: Viewer, id: string, archived: boolean): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const c = state.conversations.find((x) => x.id === id);
  if (!me || !c || !c.pair.includes(me)) return fail('That conversation isn’t yours.');
  set({ conversations: state.conversations.map((x) => (x.id === id ? { ...x, archived: { ...x.archived, [me]: archived } } : x)) });
  return ok(true);
}

export function blockedMembers(claimed: Viewer): Promise<MemberCard[]> {
  const me = trusted(claimed).member?.id;
  return delay(me ? state.blocks.filter((b) => b.blocker === me).map((b) => cardOf(b.blocked)).filter((c): c is MemberCard => Boolean(c)) : []);
}

export function setBlocked(claimed: Viewer, memberId: string, blocked: boolean): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in first.');
  if (memberId === me) return fail('You can’t block yourself.');
  const rest = state.blocks.filter((b) => !(b.blocker === me && b.blocked === memberId));
  set({ blocks: blocked ? [...rest, { blocker: me, blocked: memberId }] : rest });
  return ok(true);
}

// The Lounge chat -------------------------------------------------------------------------------------------------

export function listLounge(claimed: Viewer): Promise<LoungeMessage[]> {
  const v = trusted(claimed);
  if (!v.member) return delay([]);
  const mod = canModerate(v);
  return delay(state.lounge.filter((m) => (!m.hidden || mod) && !trashedStore.has('member', m.authorId)).slice(-100)
    .map((m) => ({ id: m.id, author: cardOf(m.authorId) ?? { id: m.authorId, handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } }, body: m.body, createdAt: m.createdAt, hidden: Boolean(m.hidden) })));
}

export function postLounge(claimed: Viewer, body: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to chat in the Lounge.');
  if (!active(me)) return fail('Your account can’t chat right now.');
  const words = body.trim();
  if (!words) return fail('Write a message first.');
  if (words.length > MESSAGE_LIMITS.lounge) return fail('Keep a Lounge message to 1,000 characters.');
  if (state.lounge.filter((m) => m.authorId === me && Date.parse(m.createdAt) > Date.now() - MIN).length >= MESSAGE_LIMITS.loungePerMinute) {
    return fail('Slow down a little: 10 Lounge messages a minute at most.');
  }
  const id = newId('lg');
  set({ lounge: [...state.lounge, { id, authorId: me, body: words, createdAt: now() }].slice(-500) });
  return ok(id);
}

export function hideLounge(claimed: Viewer, id: string, hidden: boolean): Promise<WriteResult<true>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can hide Lounge messages.');
  if (!state.lounge.some((m) => m.id === id)) return fail('That message isn’t here.');
  set({ lounge: state.lounge.map((m) => (m.id === id ? { ...m, hidden } : m)) });
  return ok(true);
}

// Reporting chat messages ---------------------------------------------------------------------------------------

export function reportMessage(claimed: Viewer, input: { loungeMessageId?: string; directMessageId?: string; reason: string; note?: string }): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to report a message.');
  const lounge = input.loungeMessageId ? state.lounge.find((m) => m.id === input.loungeMessageId && !m.hidden) : undefined;
  const direct = input.directMessageId ? state.messages.find((m) => m.id === input.directMessageId && !m.hidden && state.conversations.find((c) => c.id === m.conversationId)?.pair.includes(me)) : undefined;
  const msg = lounge ?? direct;
  if (!msg) return fail('That message isn’t here.');
  const authorId = lounge ? lounge.authorId : direct!.senderId;
  if (authorId === me) return fail('That’s your own message.');
  if (input.reason === 'other' && !input.note?.trim()) return fail('Say a few words about what’s wrong.');
  if (state.reports.some((r) => r.reporterId === me && r.status === 'open' && r.loungeMessageId === (lounge?.id ?? null) && r.directMessageId === (direct?.id ?? null))) {
    return fail('You already reported this message. Moderators will look at it.');
  }
  set({ reports: [...state.reports, { id: newId('mrep'), loungeMessageId: lounge?.id ?? null, directMessageId: direct?.id ?? null, reporterId: me, authorId, body: msg.body, reason: input.reason, note: (input.note ?? '').trim().slice(0, 500), createdAt: now(), status: 'open' }] });
  return ok(true);
}

export function chatReportQueue(claimed: Viewer): Promise<ChatReportItem[]> {
  if (!canModerate(trusted(claimed))) return delay([]);
  const groups = new Map<string, ChatReportItem>();
  for (const r of state.reports.filter((x) => x.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = `${r.loungeMessageId}:${r.directMessageId}`;
    const item = groups.get(key) ?? { where: r.loungeMessageId ? 'lounge' : 'direct', loungeMessageId: r.loungeMessageId, directMessageId: r.directMessageId, author: cardOf(r.authorId), body: r.body, reports: [] };
    item.reports.push({ id: r.id, reason: r.reason, note: r.note, createdAt: r.createdAt });
    groups.set(key, item);
  }
  return delay([...groups.values()]);
}

export function resolveChatReport(claimed: Viewer, item: { loungeMessageId: string | null; directMessageId: string | null }, action: 'hide' | 'dismiss'): Promise<WriteResult<number>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can resolve chat reports.');
  if (action === 'hide') {
    if (item.loungeMessageId) set({ lounge: state.lounge.map((m) => (m.id === item.loungeMessageId ? { ...m, hidden: true } : m)) });
    else set({ messages: state.messages.map((m) => (m.id === item.directMessageId ? { ...m, hidden: true } : m)) });
  }
  let n = 0;
  set({ reports: state.reports.map((r) => (r.status === 'open' && r.loungeMessageId === item.loungeMessageId && r.directMessageId === item.directMessageId ? (n++, { ...r, status: action === 'hide' ? 'actioned' : 'dismissed' }) : r)) });
  return ok(n);
}

// Projects & Challenges ----------------------------------------------------------------------------------------

const ownsProject = (v: Viewer, projectId: string) => isSuperAdmin(v) || (Boolean(v.member) && projectStore.byId(projectId)?.ownerId === v.member!.id);

export function getProjectDetail(claimed: Viewer, projectId: string): Promise<ProjectDetail> {
  const v = trusted(claimed);
  const me = v.member?.id ?? null;
  const p = projectStore.byId(projectId);
  const team: TeamMember[] = state.team.filter((t) => t.projectId === projectId && active(t.memberId)).map((t) => ({ member: cardOf(t.memberId)!, role: t.role, joinedAt: t.joinedAt }));
  const isOwner = ownsProject(v, projectId);
  const isOnTeam = Boolean(me) && (p?.ownerId === me || state.team.some((t) => t.projectId === projectId && t.memberId === me));
  const requests = state.requests.filter((r) => r.projectId === projectId && (isOwner || r.requesterId === me))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r): JoinRequest => ({ id: r.id, projectId, requester: cardOf(r.requesterId)!, role: r.role, message: r.message, status: r.status, createdAt: r.createdAt }))
    .filter((r) => r.requester);
  const pending = requests.some((r) => r.requester.id === me && r.status === 'pending');
  const reason = !me ? 'Sign in to ask to join.' : !p || p.status === 'closed' ? 'This project isn’t taking people right now.'
    : isOnTeam ? null : access(v, 'projects') !== 'full' ? 'Joining projects starts at the Aspiring Storyteller tier.' : pending ? 'You asked to join. The owner will answer.' : null;
  return delay({ team, requests, isOwner, isOnTeam, canAskToJoin: !isOnTeam && !reason, joinBlockedReason: isOnTeam ? null : reason });
}

export function requestToJoin(claimed: Viewer, projectId: string, role: string, message: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to ask to join.');
  if (access(v, 'projects') !== 'full') return fail('Joining projects starts at the Aspiring Storyteller tier.');
  const p = projectStore.byId(projectId);
  if (!p) return fail('That project isn’t here.');
  if (p.status === 'closed') return fail('This project isn’t taking people right now.');
  if (p.ownerId === me || state.team.some((t) => t.projectId === projectId && t.memberId === me)) return fail('You’re already on this team.');
  if (role.trim().length < 2) return fail('Say which role you’d like to take on.');
  if (message.trim().length < 10) return fail('Write a few words about yourself (10 characters or more).');
  if (state.requests.some((r) => r.projectId === projectId && r.requesterId === me && r.status === 'pending')) return fail('You already asked to join. The owner will answer.');
  const id = newId('req');
  set({ requests: [...state.requests, { id, projectId, requesterId: me, role: role.trim().slice(0, 80), message: message.trim().slice(0, 1000), status: 'pending', createdAt: now() }] });
  notify(p.ownerId, 'join_request', me, `/projects/${projectId}`);
  return ok(id);
}

export function answerJoinRequest(claimed: Viewer, requestId: string, accept: boolean): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const r = state.requests.find((x) => x.id === requestId);
  if (!r || !ownsProject(v, r.projectId)) return fail('That request isn’t yours to answer.');
  if (r.status !== 'pending') return fail('That request was already answered.');
  set({
    requests: state.requests.map((x) => (x.id === requestId ? { ...x, status: accept ? 'accepted' : 'declined' } : x)),
    team: accept && !state.team.some((t) => t.projectId === r.projectId && t.memberId === r.requesterId) ? [...state.team, { projectId: r.projectId, memberId: r.requesterId, role: r.role, joinedAt: now() }] : state.team,
  });
  notify(r.requesterId, 'join_answer', v.member?.id, `/projects/${r.projectId}`, accept ? 'accepted' : 'declined');
  return ok(true);
}

export function withdrawJoinRequest(claimed: Viewer, requestId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const r = state.requests.find((x) => x.id === requestId && x.requesterId === me && x.status === 'pending');
  if (!r) return fail('There’s no open request to withdraw.');
  set({ requests: state.requests.map((x) => (x.id === requestId ? { ...x, status: 'withdrawn' } : x)) });
  return ok(true);
}

export function leaveProject(claimed: Viewer, projectId: string, memberId: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (memberId !== v.member?.id && !ownsProject(v, projectId)) return fail('Only the owner can remove people from the team.');
  if (!state.team.some((t) => t.projectId === projectId && t.memberId === memberId)) return fail('That person isn’t on the team.');
  set({ team: state.team.filter((t) => !(t.projectId === projectId && t.memberId === memberId)) });
  return ok(true);
}

// Casting calls, the Job board and applications -------------------------------------------------------------------

export interface PostingAccess { canPostCasting: boolean; canApplyCasting: boolean; canPostJob: boolean; canApplyJob: boolean; canShareRoughCut: boolean; canSubmitScreening: boolean }

export function postingAccess(claimed: Viewer): PostingAccess {
  const v = trusted(claimed);
  const signedIn = Boolean(v.member);
  return {
    canPostCasting: meets(v, 'filmmaker'), canApplyCasting: meets(v, 'talent'),
    canPostJob: meets(v, 'filmmaker'), canApplyJob: signedIn && access(v, 'jobs') !== 'locked',
    canShareRoughCut: meets(v, 'filmmaker'), canSubmitScreening: signedIn && access(v, 'screening') !== 'locked',
  };
}

export function castingProblems(c: NewCastingCall): string[] {
  const e: string[] = [];
  if (c.title.trim().length < 3 || c.title.trim().length > 100) e.push('Give it a title of 3 to 100 characters.');
  if (c.roleName.trim().length < 2 || c.roleName.trim().length > 80) e.push('Name the role (2 to 80 characters).');
  if (c.description.trim().length < 10) e.push('Describe it in 10 characters or more.');
  if (c.description.trim().length > 3000) e.push('The description is too long.');
  if (c.paid && c.pay.trim().length < 2) e.push('Say what a paid role pays.');
  if (c.location.length > 100) e.push('Keep the location to 100 characters.');
  return e;
}

export function jobProblems(j: NewJob): string[] {
  const e: string[] = [];
  if (j.title.trim().length < 3 || j.title.trim().length > 100) e.push('Give it a title of 3 to 100 characters.');
  if (j.description.trim().length < 10) e.push('Describe it in 10 characters or more.');
  if (j.description.trim().length > 4000) e.push('The description is too long.');
  if (j.kind !== 'gig' && j.kind !== 'crew_call') e.push('Choose paid gig or crew call.');
  if (j.rate.trim().length < 2 || j.rate.trim().length > 120) e.push('Every job on the board says what it pays.');
  else if (/^(unpaid|none|free|0|\$0|deferred|credit|copy)$/i.test(j.rate.trim())) e.push('The Job board is for paid work. Post unpaid roles as a project instead.');
  if (j.location.length > 100) e.push('Keep the location to 100 characters.');
  return e;
}

const callView = (c: StoredCall): CastingCall => { const { postedById, ...rest } = c; return { ...rest, postedBy: cardOf(postedById) }; };
const jobView = (j: StoredJob): Job => { const { postedById, ...rest } = j; return { ...rest, postedBy: cardOf(postedById) }; };
const seeCalls = (v: Viewer) => Boolean(v.member) && access(v, 'projects') !== 'locked';

export function listCastingCalls(claimed: Viewer, opts: { projectId?: string; includeClosed?: boolean } = {}): Promise<CastingCall[]> {
  const v = trusted(claimed);
  if (!seeCalls(v)) return delay([]);
  return delay(state.calls.filter((c) => (opts.includeClosed || c.status === 'open') && (!opts.projectId || c.projectId === opts.projectId) && active(c.postedById)
    && (!c.projectId || projectStore.byId(c.projectId))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(callView));
}

export function getCastingCall(claimed: Viewer, id: string): Promise<CastingCall | null> {
  const v = trusted(claimed);
  const c = state.calls.find((x) => x.id === id);
  return delay(c && seeCalls(v) && active(c.postedById) ? callView(c) : null);
}

export function saveCastingCall(claimed: Viewer, id: string | null, input: NewCastingCall): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in first.');
  const e = castingProblems(input);
  if (e.length) return fail(...e);
  const fields = { title: input.title.trim(), roleName: input.roleName.trim(), description: input.description.trim(), paid: input.paid, pay: input.pay.trim().slice(0, 120), shootDates: input.shootDates.trim().slice(0, 120), location: input.location.trim(), remote: input.remote, applyBy: input.applyBy || null };
  if (!id) {
    if (!meets(v, 'filmmaker')) return fail('Posting casting calls starts at the Filmmaker tier.');
    if (input.projectId && !ownsProject(v, input.projectId)) return fail('You can only add casting calls to your own projects.');
    const newIdValue = newId('cc');
    set({ calls: [...state.calls, { id: newIdValue, projectId: input.projectId ?? null, ...fields, status: 'open', postedById: me, createdAt: now() }] });
    return ok(newIdValue);
  }
  const c = state.calls.find((x) => x.id === id);
  if (!c || (c.postedById !== me && !isSuperAdmin(v))) return fail('That casting call isn’t yours to edit.');
  set({ calls: state.calls.map((x) => (x.id === id ? { ...x, ...fields, status: input.status ?? x.status } : x)) });
  return ok(id);
}

export function listJobs(claimed: Viewer, opts: { includeClosed?: boolean } = {}): Promise<Job[]> {
  const v = trusted(claimed);
  if (!v.member || access(v, 'jobs') === 'locked') return delay([]);
  return delay(state.jobs.filter((j) => (opts.includeClosed || j.status === 'open') && active(j.postedById)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(jobView));
}

export function getJob(claimed: Viewer, id: string): Promise<Job | null> {
  const v = trusted(claimed);
  const j = state.jobs.find((x) => x.id === id);
  return delay(j && v.member && access(v, 'jobs') !== 'locked' && active(j.postedById) ? jobView(j) : null);
}

export function saveJob(claimed: Viewer, id: string | null, input: NewJob): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in first.');
  const e = jobProblems(input);
  if (e.length) return fail(...e);
  const fields = { title: input.title.trim(), kind: input.kind, department: input.department.trim().slice(0, 60), rate: input.rate.trim(), dates: input.dates.trim().slice(0, 120), location: input.location.trim(), remote: input.remote, description: input.description.trim(), applyBy: input.applyBy || null };
  if (!id) {
    if (!meets(v, 'filmmaker')) return fail('Posting on the Job board starts at the Filmmaker tier.');
    const jid = newId('job');
    set({ jobs: [...state.jobs, { id: jid, ...fields, status: 'open', postedById: me, createdAt: now() }] });
    return ok(jid);
  }
  const j = state.jobs.find((x) => x.id === id);
  if (!j || (j.postedById !== me && !isSuperAdmin(v))) return fail('That job isn’t yours to edit.');
  set({ jobs: state.jobs.map((x) => (x.id === id ? { ...x, ...fields, status: input.status ?? x.status } : x)) });
  return ok(id);
}

const isReel = (url: string) => { const e = embedFromUrl(url); return e?.provider === 'youtube' || e?.provider === 'vimeo'; };

export function applicationProblems(target: 'casting' | 'job', message: string, link: string): string[] {
  const e: string[] = [];
  const words = message.trim();
  if (words.length < 10) e.push('Write a few words about why you’re right for it (10 characters or more).');
  if (words.length > 1500) e.push('Keep your note to 1,500 characters.');
  const url = link.trim();
  if (url && target === 'casting' && !isReel(url)) e.push('Add a YouTube or Vimeo link to your reel, or leave it empty.');
  if (url && target === 'job' && !/^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/.test(url)) e.push('Add a link that starts with https://, or leave it empty.');
  return e;
}

export function apply(claimed: Viewer, input: { castingCallId?: string; jobId?: string; message: string; link: string }): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to apply.');
  const target = input.castingCallId ? 'casting' : 'job';
  if (target === 'casting' && !meets(v, 'talent')) return fail('Applying to casting calls starts at the Talent tier.');
  if (target === 'job' && access(v, 'jobs') === 'locked') return fail('The Job board isn’t part of your membership.');
  const listing = input.castingCallId ? state.calls.find((c) => c.id === input.castingCallId) : state.jobs.find((j) => j.id === input.jobId);
  if (!listing) return fail('That listing isn’t here.');
  if (listing.postedById === me) return fail('That’s your own listing.');
  if (listing.status !== 'open' || (listing.applyBy && listing.applyBy < now().slice(0, 10))) return fail('Applications are closed.');
  const e = applicationProblems(target, input.message, input.link);
  if (e.length) return fail(...e);
  if (state.applications.some((a) => a.applicantId === me && (a.castingCallId ?? null) === (input.castingCallId ?? null) && (a.jobId ?? null) === (input.jobId ?? null))) return fail('You already applied.');
  const id = newId('app');
  set({ applications: [...state.applications, { id, castingCallId: input.castingCallId ?? null, jobId: input.jobId ?? null, applicantId: me, message: input.message.trim(), link: input.link.trim() || null, status: 'submitted', createdAt: now() }] });
  notify(listing.postedById, 'application', me, input.castingCallId ? `/casting/${input.castingCallId}` : `/jobs/${input.jobId}`);
  return ok(id);
}

const postedByMe = (v: Viewer, a: { castingCallId: string | null; jobId: string | null }) => isSuperAdmin(v)
  || (a.castingCallId ? state.calls.find((c) => c.id === a.castingCallId)?.postedById === v.member?.id : state.jobs.find((j) => j.id === a.jobId)?.postedById === v.member?.id);
const appView = (a: StoredApplication): Application | null => { const { applicantId, ...rest } = a; const applicant = cardOf(applicantId); return applicant ? { ...rest, applicant } : null; };

/** For a casting call or job: everything for the poster, only your own for an applicant. */
export function listApplications(claimed: Viewer, target: { castingCallId?: string; jobId?: string }): Promise<Application[]> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return delay([]);
  return delay(state.applications.filter((a) => (target.castingCallId ? a.castingCallId === target.castingCallId : a.jobId === target.jobId) && (a.applicantId === me || postedByMe(v, a)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(appView).filter((a): a is Application => Boolean(a)));
}

export function setApplicationStatus(claimed: Viewer, applicationId: string, status: ApplicationStatus): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const a = state.applications.find((x) => x.id === applicationId);
  if (!a) return fail('That application isn’t here.');
  if (status === 'withdrawn') { if (a.applicantId !== v.member?.id) return fail('Only the applicant can withdraw.'); }
  else {
    if (!postedByMe(v, a)) return fail('Only the person who posted it can answer applications.');
    if (status === 'hired' && !a.jobId) return fail('Casting calls use shortlisted and declined.');
  }
  if (a.status === 'withdrawn') return fail('That application was withdrawn.');
  set({ applications: state.applications.map((x) => (x.id === applicationId ? { ...x, status } : x)) });
  if ((status === 'shortlisted' || status === 'declined' || status === 'hired') && status !== a.status) {
    notify(a.applicantId, 'application_update', v.member?.id, a.castingCallId ? `/casting/${a.castingCallId}` : `/jobs/${a.jobId}`, status);
  }
  return ok(true);
}

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

export function filmProblems(f: NewFilm): string[] {
  const e: string[] = [];
  if (f.title.trim().length < 2 || f.title.trim().length > 100) e.push('Give the film a title (2 to 100 characters).');
  if (f.logline.trim().length < 10 || f.logline.trim().length > 300) e.push('Write a logline of 10 to 300 characters.');
  if (!isReel(f.videoUrl.trim())) e.push('Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.');
  if (f.runtimeMinutes !== null && (!Number.isInteger(f.runtimeMinutes) || f.runtimeMinutes < 1 || f.runtimeMinutes > 300)) e.push('Runtime is 1 to 300 minutes.');
  if (!f.consentRights) e.push('Confirm you have the rights to share this film.');
  if (!f.consentPeople) e.push('Confirm everyone on screen agreed to be shown to members.');
  if (f.kind === 'screening' && f.audience !== 'members') e.push('Screening room films are shown to all members.');
  return e;
}

function canWatch(v: Viewer, f: StoredFilm): boolean {
  if (v.member?.id === f.ownerId || canModerate(v)) return true;
  if (!v.member || f.status !== 'listed' || !active(f.ownerId)) return false;
  if (access(v, f.kind === 'rough_cut' ? 'rough_cuts' : 'screening') === 'locked') return false;
  return f.audience === 'members' ? true : f.audience === 'filmmakers' ? meets(v, 'filmmaker') : false;
}

function filmView(v: Viewer, f: StoredFilm): Film {
  const { ownerId, ...rest } = f;
  const votes = state.votes.filter((x) => x.filmId === f.id);
  return { ...rest, owner: cardOf(ownerId)!, votes: votes.length, votedByMe: votes.some((x) => x.memberId === v.member?.id), awards: state.awards.filter((a) => a.filmId === f.id).map((a) => ({ id: a.id, title: a.title })) };
}

/** Listed films of one kind, plus your own (any status), plus pending ones for moderators. */
export function listFilms(claimed: Viewer, kind: FilmKind): Promise<Film[]> {
  const v = trusted(claimed);
  return delay(state.films.filter((f) => f.kind === kind && f.status !== 'withdrawn' && canWatch(v, f) && (f.status === 'listed' || f.ownerId === v.member?.id || canModerate(v)) && cardOf(f.ownerId))
    .sort((a, b) => (b.listedAt ?? b.createdAt).localeCompare(a.listedAt ?? a.createdAt)).map((f) => filmView(v, f)));
}

export function getFilm(claimed: Viewer, id: string): Promise<Film | null> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === id && x.status !== 'withdrawn');
  return delay(f && canWatch(v, f) && cardOf(f.ownerId) ? filmView(v, f) : null);
}

export function challengeEntries(claimed: Viewer, challengeId: string): Promise<Film[]> {
  const v = trusted(claimed);
  return delay(state.films.filter((f) => f.challengeId === challengeId && f.status === 'listed' && canWatch(v, f)).map((f) => filmView(v, f)));
}

export function submitFilm(claimed: Viewer, input: NewFilm): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to share a film.');
  if (input.kind === 'rough_cut' && !meets(v, 'filmmaker')) return fail('Sharing Rough Cuts starts at the Filmmaker tier.');
  if (input.kind === 'screening' && access(v, 'screening') === 'locked') return fail('The Screening room isn’t part of your membership.');
  const e = filmProblems(input);
  if (input.challengeId) { const c = projectStore.byId(input.challengeId); if (!c || c.kind !== 'Challenge' || c.status === 'closed') e.push('That challenge isn’t open.'); }
  if (e.length) return fail(...e);
  if (state.films.filter((f) => f.ownerId === me && Date.parse(f.createdAt) > Date.now() - DAY).length >= 5) return fail('You’ve shared 5 films today. Try again tomorrow.');
  const id = newId('film');
  const listed = input.kind === 'rough_cut';
  set({ films: [...state.films, { id, kind: input.kind, ownerId: me, title: input.title.trim(), logline: input.logline.trim(), videoUrl: input.videoUrl.trim(), runtimeMinutes: input.runtimeMinutes, credits: input.credits.trim().slice(0, 1500), feedbackWanted: input.feedbackWanted.trim().slice(0, 500), audience: input.audience, challengeId: input.challengeId, status: listed ? 'listed' : 'pending', reviewNote: null, createdAt: now(), listedAt: listed ? now() : null }] });
  return ok(id);
}

export function reviewFilm(claimed: Viewer, id: string, decision: 'listed' | 'declined', note: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only community moderators review Screening room films.');
  const f = state.films.find((x) => x.id === id && x.status !== 'withdrawn');
  if (!f) return fail('That film isn’t here.');
  set({ films: state.films.map((x) => (x.id === id ? { ...x, status: decision, reviewNote: note.trim().slice(0, 500) || null, listedAt: decision === 'listed' ? x.listedAt ?? now() : null } : x)) });
  notify(f.ownerId, 'film_review', v.member?.id, `/screening/${id}`, decision);
  return ok(true);
}

export function withdrawFilm(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const f = state.films.find((x) => x.id === id && x.ownerId === me && x.status !== 'withdrawn');
  if (!f) return fail('That film isn’t yours to take down.');
  set({ films: state.films.map((x) => (x.id === id ? { ...x, status: 'withdrawn', listedAt: null } : x)) });
  return ok(true);
}

export function listFeedback(claimed: Viewer, filmId: string): Promise<FilmFeedback[]> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === filmId);
  if (!f || !canWatch(v, f)) return delay([]);
  const mod = canModerate(v);
  return delay(state.feedback.filter((x) => x.filmId === filmId && (!x.hidden || mod) && active(x.authorId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((x) => ({ id: x.id, author: cardOf(x.authorId)!, body: x.body, atSeconds: x.atSeconds, createdAt: x.createdAt, hidden: Boolean(x.hidden) })));
}

export function addFeedback(claimed: Viewer, filmId: string, body: string, atSeconds: number | null): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to leave feedback.');
  const f = state.films.find((x) => x.id === filmId);
  if (!f || !canWatch(v, f)) return fail('That film isn’t here.');
  if (f.status !== 'listed') return fail('Feedback opens once the film is listed.');
  const words = body.trim();
  if (words.length < 2 || words.length > 2000) return fail('Feedback is 2 to 2,000 characters.');
  if (atSeconds !== null && (atSeconds < 0 || atSeconds > 18000)) return fail('That time code isn’t in the film.');
  const id = newId('fb');
  set({ feedback: [...state.feedback, { id, filmId, authorId: me, body: words, atSeconds, createdAt: now() }] });
  notify(f.ownerId, 'film_feedback', me, `${f.kind === 'rough_cut' ? '/rough-cuts/' : '/screening/'}${filmId}`);
  return ok(id);
}

export function hideFeedback(claimed: Viewer, id: string, hidden: boolean): Promise<WriteResult<true>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can hide feedback.');
  set({ feedback: state.feedback.map((x) => (x.id === id ? { ...x, hidden } : x)) });
  return ok(true);
}

export function voteForFilm(claimed: Viewer, filmId: string, voted: boolean): Promise<WriteResult<number>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to vote.');
  const f = state.films.find((x) => x.id === filmId);
  if (!f || f.kind !== 'screening' || f.status !== 'listed' || !canWatch(v, f)) return fail('Voting is for films in the Screening room.');
  if (f.ownerId === me) return fail('You can’t vote for your own film.');
  const rest = state.votes.filter((x) => !(x.filmId === filmId && x.memberId === me));
  set({ votes: voted ? [...rest, { filmId, memberId: me }] : rest });
  return ok(state.votes.filter((x) => x.filmId === filmId).length);
}

export function giveAward(claimed: Viewer, filmId: string, title: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin gives awards.');
  const f = state.films.find((x) => x.id === filmId && x.status === 'listed');
  if (!f) return fail('Awards go to listed films.');
  if (title.trim().length < 2 || title.trim().length > 60) return fail('Name the award (2 to 60 characters).');
  const id = newId('aw');
  set({ awards: [...state.awards, { id, filmId, title: title.trim() }] });
  notify(f.ownerId, 'film_award', v.member?.id, `${f.kind === 'rough_cut' ? '/rough-cuts/' : '/screening/'}${filmId}`);
  return ok(id);
}

export function removeAward(claimed: Viewer, awardId: string): Promise<WriteResult<true>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin removes awards.');
  set({ awards: state.awards.filter((a) => a.id !== awardId) });
  return ok(true);
}
