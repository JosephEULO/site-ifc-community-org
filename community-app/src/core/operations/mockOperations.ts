/**
 * DEMO admin and operations (milestone 7), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113110000_admin_operations.sql and supabase/tests/adminOps.test.ts):
 *   - the trash hides things everywhere at once, puts them back, and removes them after 30 days;
 *   - member invites can be sent again or cancelled (no email is sent in the preview);
 *   - site health shows errors this browser caught, and the upkeep can be run by hand;
 *   - the Support chat's helper is a SCRIPTED DEMO that quotes the help text. It isn't connected to Claude:
 *     on the live site the support-helper Edge Function writes the answers.
 * Saved to this browser's localStorage only.
 */
import type { FrontSiteSignup } from '@/core/chapters/site';
import { store } from '../api/store';
import { postStore } from '../api/postStore';
import { eventStore } from '../api/eventStore';
import { projectStore } from '../api/projectStore';
import { adminStore, spaceStore } from '../api/adminStore';
import { trashedStore } from '../api/trashedStore';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '../api/seed';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { DRAFT_HELP_TEXT } from './helpText';
import { t } from '@/core/i18n';
import {
  DEFAULT_RETENTION, RETENTION_LIMITS, type BugInput, type BugReport, type BugStatus, type ClientErrorInput, type ClientErrorRow, type HelpPage,
  type MemberInviteRow, type RetentionSettings, type SiteHealth, type SupportChat, type SupportChatWithMessages, type SupportMessage,
  type SupportSettings, type TrashEntry, type TrashKind, type UpkeepRun,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 140;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const DAY = 86_400_000;
const now = () => new Date().toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export const ONLY_SUPER_ADMIN = 'Only the Super Admin can do that.';
export const ONLY_SUPPORT_TEAM = 'Only the support team can do that.';
/** Shown wherever the demo helper speaks. */
export const DEMO_HELPER_LABEL = 'Preview: a scripted demo of the AI helper that quotes the help text. On the live site Claude writes the answers.';
/** DEMO_HELPER_LABEL in the member's language, for screens. */
export const demoHelperLabel = () => t('core:Operations.demoHelper');

/** The viewer as the demo stores know them, never as the screen claims. */
function trusted(claimed: Viewer): Viewer {
  const member = claimed.member ? store.byId(claimed.member.id) ?? null : null;
  return { ...claimed, member };
}

interface StoredTrash extends TrashEntry { restoredAt: string | null; purgedAt: string | null }
interface StoredInvite { memberId: string; createdAt: string; expiresAt: string; sentCount: number; acceptedAt: string | null; cancelledAt: string | null }
interface StoredChat extends Omit<SupportChat, 'memberName'> { messages: SupportMessage[] }

interface State {
  trash: StoredTrash[];
  invites: Record<string, StoredInvite>;
  retention: RetentionSettings;
  upkeep: UpkeepRun[];
  errors: ClientErrorRow[];
  support: SupportSettings;
  chats: StoredChat[];
  bugs: BugReport[];
}

const KEY = 'ifc-demo-operations-v1';

function fresh(): State {
  return {
    trash: [], invites: {}, retention: { ...DEFAULT_RETENTION }, upkeep: [], errors: [], chats: [], bugs: [],
    support: { helpText: DRAFT_HELP_TEXT, helperName: 'Support helper', helperOn: true, model: 'claude-haiku-5-5', dailyReplyCap: 200, monthlyReplyCap: 3000, memberDailyCap: 30 },
  };
}

function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...(JSON.parse(raw) as Partial<State>) };
  } catch { /* ignore */ }
  return fresh();
}

let state = load();
function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}
function set(next: Partial<State>) {
  state = { ...state, ...next };
  save();
}

export function resetDemoOperations() {
  state = fresh();
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const nameOf = (id: string | null | undefined) => (id ? store.byId(id)?.displayName ?? null : null);

// The trash ---------------------------------------------------------------------------------------------------

function findComment(commentId: string) {
  for (const p of postStore.all()) {
    const c = p.comments.find((x) => x.id === commentId);
    if (c) return { post: p, comment: c };
  }
  return null;
}

function describe(kind: TrashKind, id: string): { label: string } | { problem: string } {
  switch (kind) {
    case 'space': {
      const s = spaceStore.byId(id);
      if (!s) return { problem: 'Not found, or already in the trash.' };
      if (s.id === LAB_SPACE_ID || s.id === LOUNGE_SPACE_ID) return { problem: 'Indie Film Lab and The Lounge can’t be moved to the trash.' };
      return { label: `Room: ${s.name}` };
    }
    case 'event': {
      const e = eventStore.byId(id);
      return e ? { label: `Event: ${e.title}` } : { problem: 'Not found, or already in the trash.' };
    }
    case 'project': {
      const p = projectStore.byId(id);
      return p ? { label: `${p.kind}: ${p.title}` } : { problem: 'Not found, or already in the trash.' };
    }
    case 'post': {
      const p = postStore.byId(id);
      return p ? { label: `Post by ${nameOf(p.authorId) ?? 'a member'}: ${plain(p.body).slice(0, 80) || '(no text)'}` } : { problem: 'Not found, or already in the trash.' };
    }
    case 'comment': {
      const found = findComment(id);
      return found ? { label: `Comment by ${nameOf(found.comment.authorId) ?? 'a member'}: ${plain(found.comment.body).slice(0, 80)}` } : { problem: 'Not found, or already in the trash.' };
    }
    case 'member': {
      const m = store.all().find((x) => x.id === id && !x.deletedAt);
      if (!m) return { problem: 'Not found, or already in the trash.' };
      if (m.platformRole === 'super_admin') return { problem: 'A super-admin account can’t be moved to the trash.' };
      return { label: `Member: ${m.displayName} (@${m.handle})` };
    }
  }
}

const openTrash = () => state.trash.filter((t) => !t.restoredAt && !t.purgedAt);
const toEntry = ({ restoredAt: _r, purgedAt: _p, ...t }: StoredTrash): TrashEntry => t;

export function listTrash(claimed: Viewer): Promise<TrashEntry[] | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  purgeExpired();
  return delay(openTrash().sort((a, b) => b.trashedAt.localeCompare(a.trashedAt)).map(toEntry));
}

export function trashItem(claimed: Viewer, kind: TrashKind, id: string, note?: string): Promise<WriteResult<TrashEntry>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin can move things to the trash.');
  if (kind === 'member' && id === viewer.member!.id) return fail('You can’t move your own account to the trash.');
  const d = describe(kind, id);
  if ('problem' in d) return fail(d.problem);
  const entry: StoredTrash = {
    id: newId('trash'), kind, itemId: id, label: d.label.slice(0, 200), note: note?.trim() || null, trashedAt: now(),
    trashedByName: viewer.member!.displayName, purgeAfter: new Date(Date.now() + 30 * DAY).toISOString(), restoredAt: null, purgedAt: null,
  };
  trashedStore.add(kind, id);
  set({ trash: [...state.trash, entry] });
  adminStore.log({ actorId: viewer.member!.id, area: 'trash', summary: `Moved to the trash: ${entry.label}`, detail: entry.note ?? undefined });
  return ok(toEntry(entry));
}

export function restoreItem(claimed: Viewer, entryId: string): Promise<WriteResult<null>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin can restore from the trash.');
  const t = openTrash().find((x) => x.id === entryId);
  if (!t) return fail('That isn’t in the trash any more.');
  trashedStore.remove(t.kind, t.itemId);
  set({ trash: state.trash.map((x) => (x.id === entryId ? { ...x, restoredAt: now() } : x)) });
  adminStore.log({ actorId: viewer.member!.id, area: 'trash', summary: `Restored from the trash: ${t.label}` });
  return ok(null);
}

function purge(t: StoredTrash) {
  if (t.kind === 'post') postStore.purge(t.itemId);
  if (t.kind === 'comment') {
    const postId = postStore.postIdOfComment(t.itemId);
    if (postId) postStore.purgeComment(postId, t.itemId);
  }
  if (t.kind === 'event') eventStore.purge(t.itemId);
  if (t.kind === 'project') projectStore.purge(t.itemId);
  // Spaces and members stay hidden for good in the preview (the seed can't be rewritten); on the live site the
  // Space is deleted and the member's account is wiped like a deleted account.
  state = { ...state, trash: state.trash.map((x) => (x.id === t.id ? { ...x, purgedAt: now() } : x)) };
}

export function purgeItem(claimed: Viewer, entryId: string): Promise<WriteResult<null>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin can delete things for good.');
  const t = openTrash().find((x) => x.id === entryId);
  if (!t) return fail('That isn’t in the trash any more.');
  purge(t);
  save();
  adminStore.log({ actorId: viewer.member!.id, area: 'trash', summary: `Deleted for good: ${t.label}` });
  return ok(null);
}

function purgeExpired(): number {
  const due = openTrash().filter((t) => t.purgeAfter <= now());
  due.forEach(purge);
  if (due.length) save();
  return due.length;
}

// Member invites ----------------------------------------------------------------------------------------------

function inviteRecords(): StoredInvite[] {
  // Members the Super Admin added (mockApi.addMember) get an invite record the first time they're listed.
  let changed = false;
  const invites = { ...state.invites };
  for (const i of adminStore.invites()) {
    if (!invites[i.memberId]) {
      invites[i.memberId] = { memberId: i.memberId, createdAt: i.invitedAt, expiresAt: new Date(Date.parse(i.invitedAt) + 7 * DAY).toISOString(), sentCount: 0, acceptedAt: null, cancelledAt: null };
      changed = true;
    }
  }
  if (changed) set({ invites });
  return Object.values(state.invites);
}

function inviteStatus(i: StoredInvite): MemberInviteRow['status'] {
  if (i.acceptedAt) return 'accepted';
  if (i.cancelledAt) return 'cancelled';
  if (i.expiresAt < now()) return 'expired';
  return i.sentCount > 0 ? 'sent' : 'waiting';
}

export function listMemberInvites(claimed: Viewer): Promise<MemberInviteRow[] | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay(inviteRecords().map((i) => {
    const m = store.byId(i.memberId);
    return { memberId: i.memberId, name: m?.displayName ?? 'Member', handle: m?.handle ?? '', status: inviteStatus(i), sentCount: i.sentCount, createdAt: i.createdAt, expiresAt: i.expiresAt };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}

/** The preview has no invite emails, so an invite link only explains what would happen. */
export function acceptMemberInvite(_code: string): Promise<WriteResult<null> & { /** They finish the main site's sign-up first (switch finish_signup_first). */ frontSite?: FrontSiteSignup }> {
  return delay({ ok: false as const, errors: [acceptInviteDemo()] });
}
export const ACCEPT_INVITE_DEMO = 'This preview uses demo accounts, so invite links don’t sign anyone in. On the live site this link signs the new member in and asks them to choose a password.';
/** ACCEPT_INVITE_DEMO in the member's language: what the preview answers, and what the screen compares and shows. */
export const acceptInviteDemo = () => t('core:Operations.acceptInviteDemo');

export function resendMemberInvite(claimed: Viewer, memberId: string): Promise<WriteResult<null>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin sends invites.');
  const i = inviteRecords().find((x) => x.memberId === memberId);
  if (!i || i.acceptedAt) return fail('There’s no invite waiting for this member.');
  if (trashedStore.has('member', memberId)) return fail('Restore the member from the trash first.');
  set({ invites: { ...state.invites, [memberId]: { ...i, cancelledAt: null, expiresAt: new Date(Date.now() + 7 * DAY).toISOString() } } });
  adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `Sent the email invite again to ${nameOf(memberId) ?? 'a member'}` });
  return ok(null);
}

export async function cancelMemberInvite(claimed: Viewer, memberId: string): Promise<WriteResult<null>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin cancels invites.');
  const i = inviteRecords().find((x) => x.memberId === memberId);
  if (!i || i.acceptedAt || i.cancelledAt) return fail('There’s no invite waiting for this member.');
  set({ invites: { ...state.invites, [memberId]: { ...i, cancelledAt: now() } } });
  adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `Cancelled the email invite to ${nameOf(memberId) ?? 'a member'}` });
  const trashed = await trashItem(claimed, 'member', memberId, 'Invite cancelled before it was used');
  return trashed.ok ? { ok: true, value: null } : trashed;
}

// Site health and retention -----------------------------------------------------------------------------------

export function reportClientError(input: ClientErrorInput): Promise<void> {
  const message = input.message.trim().slice(0, 500);
  if (!message) return delay(undefined);
  const page = (input.page ?? '').replace(/[?#].*$/, '').slice(0, 300) || null;
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const same = state.errors.find((e) => e.message === message && e.page === page && e.lastAt > hourAgo);
  if (same) set({ errors: state.errors.map((e) => (e === same ? { ...e, times: e.times + 1, lastAt: now() } : e)) });
  else set({ errors: [{ id: newId('err'), message, page, times: 1, firstAt: now(), lastAt: now(), appVersion: input.appVersion ?? null }, ...state.errors].slice(0, 200) });
  return delay(undefined);
}

export function getSiteHealth(claimed: Viewer): Promise<SiteHealth | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  const dayAgo = new Date(Date.now() - DAY).toISOString();
  const errors24h = state.errors.filter((e) => e.lastAt > dayAgo).reduce((n, e) => n + e.times, 0);
  const lastUpkeepAt = state.upkeep[0]?.at ?? null;
  const alerts = [
    ...(errors24h >= 50 ? [`${errors24h} errors reported in the last day.`] : []),
    'No nightly backup has been recorded yet (backups run on the live site only).',
    ...(!lastUpkeepAt || lastUpkeepAt < new Date(Date.now() - 1.5 * DAY).toISOString() ? ['The daily upkeep hasn’t run in the last day and a half.'] : []),
  ];
  return delay({
    errors24h, emailsWaiting: 0, emailsFailed7d: 0, lastBackupAt: null, lastUpkeepAt,
    labWaiting: 0, reportsOpen: 0,
    bugsOpen: state.bugs.filter((b) => b.status === 'new' || b.status === 'looking').length,
    supportWaiting: state.chats.filter((c) => c.status === 'open' && c.wantsPerson).length,
    trashItems: openTrash().length, stripeConnected: false, helperOn: state.support.helperOn, alerts,
    retention: state.retention, recentErrors: state.errors.slice(0, 50), upkeepRuns: state.upkeep.slice(0, 10), aiUsage: [],
  });
}

export function saveRetentionSettings(claimed: Viewer, patch: Partial<RetentionSettings>): Promise<WriteResult<RetentionSettings>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin changes how long things are kept.');
  const next = { ...state.retention };
  for (const [k, v] of Object.entries(patch) as [keyof RetentionSettings, number | null][]) {
    if (k === 'auditDays' && v === null) { next.auditDays = null; continue; }
    const [min, max] = RETENTION_LIMITS[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return fail('One of those numbers is outside what’s allowed.');
    next[k] = v as never;
  }
  set({ retention: next });
  adminStore.log({ actorId: trusted(claimed).member!.id, area: 'operations', summary: 'Changed how long data is kept' });
  return ok(next);
}

export function runUpkeepNow(claimed: Viewer): Promise<WriteResult<Record<string, number>>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin runs the upkeep.');
  const cutoff = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  const trash = purgeExpired();
  const errorsBefore = state.errors.length;
  const errors = state.errors.filter((e) => e.lastAt >= cutoff(state.retention.clientErrorsDays));
  const chatsBefore = state.chats.length;
  const chats = state.chats.filter((c) => c.status !== 'closed' || c.lastMessageAt >= cutoff(state.retention.supportDays));
  const removed = { trash, errorReports: errorsBefore - errors.length, supportChats: chatsBefore - chats.length };
  set({ errors, chats, upkeep: [{ at: now(), byHand: true, removed }, ...state.upkeep].slice(0, 30) });
  adminStore.log({ actorId: viewer.member!.id, area: 'operations', summary: 'Ran the data upkeep by hand' });
  return ok(removed);
}

// Support -------------------------------------------------------------------------------------------------------

export function getHelpPage(): Promise<HelpPage> {
  return delay({ helpText: state.support.helpText, helperName: state.support.helperName, helperOn: state.support.helperOn });
}

const isStaff = (v: Viewer) => canModerate(v);

function withNames(c: StoredChat): SupportChatWithMessages {
  return { ...c, memberName: nameOf(c.memberId) ?? 'Member', messages: c.messages };
}

function chatFor(viewer: Viewer, id: string): StoredChat | null {
  const c = state.chats.find((x) => x.id === id);
  if (!c || !viewer.member) return null;
  return c.memberId === viewer.member.id || isStaff(viewer) ? c : null;
}

function putChat(c: StoredChat) {
  set({ chats: state.chats.some((x) => x.id === c.id) ? state.chats.map((x) => (x.id === c.id ? c : x)) : [c, ...state.chats] });
}

const msg = (kind: SupportMessage['kind'], body: string, authorName: string | null = null): SupportMessage =>
  ({ id: newId('msg'), kind, authorName, body: body.trim().slice(0, 4000), createdAt: now() });

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'have', 'from', 'your', 'what', 'when', 'where', 'how', 'does', 'can', 'are', 'you', 'my', 'do', 'is', 'it', 'to', 'of', 'in', 'on', 'a', 'i', 'me', 'get', 'about']);
const words = (s: string) => s.toLowerCase().match(/[a-z]{3,}/g)?.filter((w) => !STOP.has(w)) ?? [];

/** The scripted demo helper: quotes the best-matching part of the help text, or offers a person. */
export function demoHelperAnswer(helpText: string, question: string): { text: string; wantsPerson: boolean } {
  const q = question.toLowerCase();
  if (/\b(person|human|someone|real people|staff)\b/.test(q)) return { text: '', wantsPerson: true };
  if (/\b(bug|broken|error|crash|doesn'?t work|not working|won'?t load)\b/.test(q)) {
    return { text: 'Sorry about that. Please use Report a bug on this page and tell me what happened, where, on which device, and how to make it happen again. It goes straight to the team.', wantsPerson: false };
  }
  if (/\b(password|card number|cvv|security code)\b/.test(q)) {
    return { text: 'Please don’t share passwords or card details here. I can’t see or change your account or payments. For billing, open Settings, Membership, Manage billing.', wantsPerson: false };
  }
  const qw = new Set(words(question));
  const sections = helpText.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  let best = '';
  let bestScore = 0;
  for (const s of sections) {
    const score = new Set(words(s).filter((w) => qw.has(w) || [...qw].some((x) => x.length > 4 && w.startsWith(x.slice(0, 5))))).size;
    if (score > bestScore) { best = s; bestScore = score; }
  }
  if (bestScore === 0) return { text: 'I couldn’t find that in the help text. Tap “Ask for a person” and someone from the team will reply here.', wantsPerson: false };
  const [title, ...rest] = best.split('\n');
  return { text: `${rest.join(' ').trim() || title}\n\nIs there anything else I can help with?`, wantsPerson: false };
}

function helperTurn(c: StoredChat): StoredChat {
  if (c.helperPaused || c.status !== 'open' || c.messages[c.messages.length - 1]?.kind !== 'member') return c;
  if (!state.support.helperOn) {
    return { ...c, wantsPerson: true, helperPaused: true, messages: [...c.messages, msg('helper', 'The support helper is off right now, so a person from the team will reply here.')] };
  }
  const answer = demoHelperAnswer(state.support.helpText, c.messages[c.messages.length - 1]!.body);
  if (answer.wantsPerson) return { ...c, wantsPerson: true, helperPaused: true, messages: [...c.messages, msg('helper', 'I’ve asked a person from the team to reply here. You’ll see their answer in this chat.')] };
  return { ...c, messages: [...c.messages, msg('helper', answer.text)] };
}

export function listMySupportChats(claimed: Viewer): Promise<SupportChat[]> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay([]);
  return delay(state.chats.filter((c) => c.memberId === viewer.member!.id).map(withNames).map(({ messages: _m, ...c }) => c));
}

export function getSupportChat(claimed: Viewer, id: string): Promise<SupportChatWithMessages | null> {
  const c = chatFor(trusted(claimed), id);
  return delay(c ? withNames(c) : null);
}

export function startSupportChat(claimed: Viewer, text: string): Promise<WriteResult<SupportChatWithMessages>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in to chat with support.');
  if (!text.trim()) return fail('Write a message first.');
  const c: StoredChat = {
    id: newId('chat'), memberId: viewer.member.id, subject: text.trim().slice(0, 120), status: 'open', helperPaused: false, wantsPerson: false,
    createdAt: now(), lastMessageAt: now(), messages: [msg('member', text, viewer.member.displayName)],
  };
  const answered = helperTurn(c);
  putChat(answered);
  return ok(withNames(answered));
}

export function sendSupportMessage(claimed: Viewer, id: string, text: string): Promise<WriteResult<SupportChatWithMessages>> {
  const viewer = trusted(claimed);
  const c = chatFor(viewer, id);
  if (!c) return fail('Chat not found.');
  if (!text.trim()) return fail('Write a message first.');
  let next: StoredChat;
  if (c.memberId === viewer.member!.id) {
    next = helperTurn({ ...c, status: 'open', lastMessageAt: now(), messages: [...c.messages, msg('member', text, viewer.member!.displayName)] });
  } else {
    next = { ...c, status: 'open', helperPaused: true, lastMessageAt: now(), messages: [...c.messages, msg('staff', text, viewer.member!.displayName)] };
  }
  putChat(next);
  return ok(withNames(next));
}

export function askForPerson(claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const viewer = trusted(claimed);
  const c = chatFor(viewer, id);
  if (!c || c.memberId !== viewer.member!.id) return fail('Chat not found.');
  if (c.wantsPerson) return ok(withNames(c));
  const next = { ...c, wantsPerson: true, helperPaused: true, status: 'open' as const, messages: [...c.messages, msg('helper', 'I’ve asked a person from the team to reply here. You’ll see their answer in this chat.')] };
  putChat(next);
  return ok(withNames(next));
}

export function handBackToHelper(claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const viewer = trusted(claimed);
  if (!isStaff(viewer)) return fail(ONLY_SUPPORT_TEAM);
  const c = chatFor(viewer, id);
  if (!c) return fail('Chat not found.');
  const next = { ...c, helperPaused: false, wantsPerson: false };
  putChat(next);
  return ok(withNames(next));
}

export function closeSupportChat(claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const viewer = trusted(claimed);
  const c = chatFor(viewer, id);
  if (!c) return fail('Chat not found.');
  const next = { ...c, status: 'closed' as const };
  putChat(next);
  return ok(withNames(next));
}

export function supportInbox(claimed: Viewer): Promise<SupportChat[] | null> {
  const viewer = trusted(claimed);
  if (!isStaff(viewer)) return delay(null);
  return delay(state.chats.map(withNames).map(({ messages: _m, ...c }) => c)
    .sort((a, b) => Number(b.wantsPerson && b.status === 'open') - Number(a.wantsPerson && a.status === 'open') || b.lastMessageAt.localeCompare(a.lastMessageAt)));
}

export function fileBugReport(claimed: Viewer, input: BugInput): Promise<WriteResult<BugReport>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in to report a bug.');
  if (!input.whatHappened.trim()) return fail('Say what happened.');
  if (input.chatId && !chatFor(viewer, input.chatId)) return fail('Chat not found.');
  const shots = input.screenshots ?? [];
  if (shots.length > 0 && !adminStore.isModuleOn('bug_screenshots')) return fail('Screenshots are switched off right now.');
  if (shots.length > 3) return fail('Add up to 3 screenshots.');
  const bug: BugReport = {
    id: newId('bug'), reporterId: viewer.member.id, reporterName: viewer.member.displayName, chatId: input.chatId ?? null,
    whatHappened: input.whatHappened.trim().slice(0, 2000), whereSeen: input.whereSeen.trim().slice(0, 300), device: input.device.trim().slice(0, 300),
    steps: input.steps.trim().slice(0, 2000), filedByHelper: false, status: 'new', staffNote: '', createdAt: now(), screenshots: shots,
  };
  set({ bugs: [bug, ...state.bugs] });
  return ok(bug);
}

export function listBugReports(claimed: Viewer): Promise<BugReport[]> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay([]);
  return delay(isStaff(viewer) ? state.bugs : state.bugs.filter((b) => b.reporterId === viewer.member!.id));
}

export function setBugReportStatus(claimed: Viewer, id: string, status: BugStatus, note?: string): Promise<WriteResult<BugReport>> {
  const viewer = trusted(claimed);
  if (!isStaff(viewer)) return fail(ONLY_SUPPORT_TEAM);
  const b = state.bugs.find((x) => x.id === id);
  if (!b) return fail('Bug report not found.');
  const next = { ...b, status, staffNote: note ?? b.staffNote };
  set({ bugs: state.bugs.map((x) => (x.id === id ? next : x)) });
  adminStore.log({ actorId: viewer.member!.id, area: 'support', summary: `Bug report marked ${status}`, before: { status: b.status }, after: { status } });
  return ok(next);
}

export function getSupportSettings(claimed: Viewer): Promise<SupportSettings | null> {
  return delay(isStaff(trusted(claimed)) ? state.support : null);
}

export function saveSupportSettings(claimed: Viewer, patch: Partial<SupportSettings>): Promise<WriteResult<SupportSettings>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin changes support settings.');
  const next = { ...state.support, ...patch };
  if (next.helpText.length > 20000) return fail('The help text can be up to 20,000 characters.');
  if (!next.helperName.trim() || next.helperName.length > 40) return fail('The helper’s name needs 1 to 40 characters.');
  for (const [k, max] of [['dailyReplyCap', 10000], ['monthlyReplyCap', 100000], ['memberDailyCap', 500]] as const) {
    if (!Number.isInteger(next[k]) || next[k] < (k === 'memberDailyCap' ? 1 : 0) || next[k] > max) return fail('One of those settings is outside what’s allowed.');
  }
  set({ support: next });
  adminStore.log({ actorId: viewer.member!.id, area: 'support', summary: Object.keys(patch).join() === 'helpText' ? 'Edited the help text' : 'Changed the support settings' });
  return ok(next);
}
