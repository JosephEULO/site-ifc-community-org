/**
 * Admin and operations on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service ports
 * 20261113110000_admin_operations.sql one for one (data-worker/src/modules/support.js for support chats, the inbox,
 * settings, the Help page and bug reports; data-worker/src/modules/operations.js for the trash, member invites, site
 * health, retention, the upkeep and page errors), with the same read rules, and answers in the shapes the Supabase
 * functions and table reads did, so these map rows exactly as ./supabaseOperations.ts.
 *
 * What differs from the Supabase twin:
 * - Opening a member invite link signs the member in with a data-service session (no password, no magic-link token);
 *   they sign in later by emailed code, Google or Facebook.
 * - The AI support helper answers after a member writes, through the data service's helper step (piece 9), as the
 *   support-helper Edge Function did; with no AI key set, the message waits for the support team.
 * - Page errors are sent with no sign-in needed and never throw or show anything, whatever the data service answers.
 */
import { askSupportHelper } from '../guide/cloudflareGuideChat';
import { frontSiteReason, call, setSessionToken, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type * as Mock from './mockOperations';
import {
  DEFAULT_RETENTION, type BugReport, type BugStatus, type MemberInviteRow, type RetentionSettings, type SiteHealth, type SupportChat,
  type SupportChatWithMessages, type SupportMessage, type SupportSettings, type TrashEntry, type TrashKind,
} from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors.length ? e.errors : ['Something went wrong.'] });
const id = (s: string) => encodeURIComponent(s);

// The trash ---------------------------------------------------------------------------------------------------

// The same row and mapping as supabaseOperations.ts (TRASH_SELECT).
interface TrashRow { id: string; kind: TrashKind; item_id: string; label: string; note: string | null; trashed_at: string; purge_after: string; trasher: { display_name: string } | null }
const toTrash = (r: TrashRow): TrashEntry => ({ id: r.id, kind: r.kind, itemId: r.item_id, label: r.label, note: r.note, trashedAt: r.trashed_at, purgeAfter: r.purge_after, trashedByName: r.trasher?.display_name ?? null });

export const listTrash: typeof Mock.listTrash = async () => {
  const r = await call<TrashRow[]>('/trash');
  return r.ok ? (r.value ?? []).map(toTrash) : null;
};

export const trashItem: typeof Mock.trashItem = async (_claimed, kind, itemId, note) => {
  const r = await call<string>('/trash', { body: { kind, item: itemId, note: note?.trim() || null } });
  if (!r.ok) return fail(r.error);
  const read = await call<TrashRow | null>(`/trash/${id(r.value)}`);
  if (!read.ok) return fail(read.error);
  return read.value ? { ok: true, value: toTrash(read.value) } : fail('Something went wrong.');
};

export const restoreItem: typeof Mock.restoreItem = async (_claimed, entryId) => {
  const r = await call<null>(`/trash/${id(entryId)}/restore`, { body: {} });
  return r.ok ? { ok: true, value: null } : fail(r.error);
};

export const purgeItem: typeof Mock.purgeItem = async (_claimed, entryId) => {
  const r = await call<null>(`/trash/${id(entryId)}/purge`, { body: {} });
  return r.ok ? { ok: true, value: null } : fail(r.error);
};

// Member invites ----------------------------------------------------------------------------------------------

interface InviteRow { profile_id: string; created_at: string; expires_at: string | null; send_count: number; accepted_at: string | null; cancelled_at: string | null; member: { display_name: string; handle: string } | null }

/** The same as supabaseOperations.ts's inviteStatusOf. */
function inviteStatusOf(r: Pick<InviteRow, 'accepted_at' | 'cancelled_at' | 'expires_at' | 'send_count'>, nowIso = new Date().toISOString()): MemberInviteRow['status'] {
  if (r.accepted_at) return 'accepted';
  if (r.cancelled_at) return 'cancelled';
  if (r.expires_at && r.expires_at < nowIso) return 'expired';
  return r.send_count > 0 ? 'sent' : 'waiting';
}

export const listMemberInvites: typeof Mock.listMemberInvites = async () => {
  const r = await call<InviteRow[]>('/member-invites');
  if (!r.ok) return null;
  return (r.value ?? []).map((x) => ({
    memberId: x.profile_id, name: x.member?.display_name ?? 'Member (in the trash)', handle: x.member?.handle ?? '', status: inviteStatusOf(x),
    sentCount: x.send_count, createdAt: x.created_at, expiresAt: x.expires_at,
  }));
};

export const resendMemberInvite: typeof Mock.resendMemberInvite = async (_claimed, memberId) => {
  const r = await call<null>(`/member-invites/${id(memberId)}/resend`, { body: {} });
  return r.ok ? { ok: true, value: null } : fail(r.error);
};

export const cancelMemberInvite: typeof Mock.cancelMemberInvite = async (_claimed, memberId) => {
  const r = await call<null>(`/member-invites/${id(memberId)}/cancel`, { body: {} });
  return r.ok ? { ok: true, value: null } : fail(r.error);
};

/** Opens an invite link: the data service checks the code and answers a session for the invited member, kept here. */
export const acceptMemberInvite: typeof Mock.acceptMemberInvite = async (code) => {
  const r = await call<{ token?: string }>('/member-invites/accept', { body: { code } });
  const frontSite = r.ok ? null : frontSiteReason(r.error.reason);
  if (!r.ok) return { ok: false, errors: r.error.errors.length ? r.error.errors : ['This invite link isn’t valid. Ask for a new one.'], ...(frontSite ? { frontSite } : {}) };
  if (typeof r.value?.token !== 'string') return { ok: false, errors: ['You couldn’t be signed in just now. Try the link again in a minute.'] };
  setSessionToken(r.value.token);
  return { ok: true, value: null };
};

// Site health and retention -----------------------------------------------------------------------------------

/** Sends a page error. Anyone may; it never throws, whatever happens. */
export const reportClientError: typeof Mock.reportClientError = async (input) => {
  try {
    await call<null>('/client-errors', {
      body: { message: input.message, stack: input.stack ?? null, page: input.page ?? null, browser: input.browser ?? null, app_version: input.appVersion ?? null },
    });
  } catch { /* a page error report must never cause another error */ }
};

interface RetentionRow { notifications_read_days: number; notifications_unread_days: number; emails_days: number; support_days: number; bug_reports_days: number; client_errors_days: number; stripe_events_days: number; audit_days: number | null }
/** The same as supabaseOperations.ts's toRetention. */
const toRetention = (r: RetentionRow | null | undefined): RetentionSettings => (r ? {
  notificationsReadDays: r.notifications_read_days, notificationsUnreadDays: r.notifications_unread_days, emailsDays: r.emails_days, supportDays: r.support_days,
  bugReportsDays: r.bug_reports_days, clientErrorsDays: r.client_errors_days, stripeEventsDays: r.stripe_events_days, auditDays: r.audit_days,
} : { ...DEFAULT_RETENTION });

/** The same as supabaseOperations.ts's toSiteHealth. */
function toSiteHealth(h: Record<string, unknown>): SiteHealth {
  const n = (k: string) => Number(h[k] ?? 0);
  return {
    errors24h: n('errors24h'), emailsWaiting: n('emailsWaiting'), emailsFailed7d: n('emailsFailed7d'),
    lastBackupAt: (h.lastBackupAt as string | null) ?? null, lastUpkeepAt: (h.lastUpkeepAt as string | null) ?? null,
    labWaiting: n('labWaiting'), reportsOpen: n('reportsOpen'), bugsOpen: n('bugsOpen'), supportWaiting: n('supportWaiting'), trashItems: n('trashItems'),
    stripeConnected: Boolean(h.stripeConnected), helperOn: Boolean(h.helperOn), alerts: (h.alerts as string[] | undefined) ?? [],
    retention: toRetention(h.retention as RetentionRow | undefined),
    recentErrors: ((h.recentErrors as Record<string, unknown>[] | undefined) ?? []).map((e) => ({
      id: String(e.id), message: String(e.message), page: (e.page as string | null) ?? null, times: Number(e.times), firstAt: String(e.firstAt), lastAt: String(e.lastAt), appVersion: (e.appVersion as string | null) ?? null,
    })),
    upkeepRuns: ((h.upkeepRuns as { at: string; byHand: boolean; removed: Record<string, number> }[] | undefined) ?? []),
    aiUsage: ((h.aiUsage as SiteHealth['aiUsage'] | undefined) ?? []),
  };
}

export const getSiteHealth: typeof Mock.getSiteHealth = async () => {
  const r = await call<Record<string, unknown> | null>('/site-health');
  return r.ok && r.value ? toSiteHealth(r.value) : null;
};

export const saveRetentionSettings: typeof Mock.saveRetentionSettings = async (_claimed, patch: Partial<RetentionSettings>) => {
  const r = await call<null>('/retention', { body: { settings: patch } });
  if (!r.ok) return fail(r.error);
  const read = await call<RetentionRow | null>('/retention');
  return { ok: true, value: toRetention(read.ok ? read.value : null) };
};

export const runUpkeepNow: typeof Mock.runUpkeepNow = async () => {
  const r = await call<Record<string, number>>('/upkeep/run', { body: {} });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

// Support -------------------------------------------------------------------------------------------------------

export const resetDemoOperations: typeof Mock.resetDemoOperations = () => { /* nothing to reset on the live site */ };

export const getHelpPage: typeof Mock.getHelpPage = async () => {
  const r = await call<Partial<{ helpText: string; helperName: string; helperOn: boolean }> | null>('/support/help-page');
  const d = (r.ok ? r.value ?? {} : {});
  return { helpText: d.helpText ?? '', helperName: d.helperName ?? 'Support helper', helperOn: Boolean(d.helperOn) };
};

// The same rows and mapping as supabaseOperations.ts (CHAT_SELECT, the messages read and BUG_SELECT).
interface ChatRow { id: string; member_id: string; subject: string; status: 'open' | 'closed'; helper_paused: boolean; wants_person: boolean; created_at: string; last_message_at: string; member: { display_name: string } | null }
const toChat = (r: ChatRow): SupportChat => ({
  id: r.id, memberId: r.member_id, memberName: r.member?.display_name ?? 'Member', subject: r.subject, status: r.status, helperPaused: r.helper_paused,
  wantsPerson: r.wants_person, createdAt: r.created_at, lastMessageAt: r.last_message_at,
});
interface MessageRow { id: number; author_kind: SupportMessage['kind']; body: string; created_at: string; author: { display_name: string } | null }
const toMessage = (r: MessageRow): SupportMessage => ({ id: String(r.id), kind: r.author_kind, authorName: r.author?.display_name ?? null, body: r.body, createdAt: r.created_at });

export const listMySupportChats: typeof Mock.listMySupportChats = async () => {
  const r = await call<ChatRow[]>('/support/chats');
  return r.ok ? (r.value ?? []).map(toChat) : [];
};

export const getSupportChat: typeof Mock.getSupportChat = async (_claimed, chatId) => {
  const r = await call<{ chat: ChatRow | null; messages: MessageRow[] }>(`/support/chats/${id(chatId)}`);
  if (!r.ok || !r.value?.chat) return null;
  return { ...toChat(r.value.chat), messages: (r.value.messages ?? []).map(toMessage) };
};

async function reload(chatId: string): Promise<WriteResult<SupportChatWithMessages>> {
  const chat = await getSupportChat({} as Viewer, chatId);
  return chat ? { ok: true, value: chat } : fail('Chat not found.');
}

export const startSupportChat: typeof Mock.startSupportChat = async (_claimed, text) => {
  const r = await call<string>('/support/chats', { body: { first_message: text, subject: '' } });
  if (!r.ok) return fail(r.error);
  // The AI support helper answers first, as the support-helper Edge Function did (piece 9); it never throws.
  await askSupportHelper(r.value);
  return reload(r.value);
};

export const sendSupportMessage: typeof Mock.sendSupportMessage = async (_claimed, chatId, text) => {
  const r = await call<{ helperMayReply?: boolean }>(`/support/chats/${id(chatId)}/messages`, { body: { body: text } });
  if (!r.ok) return fail(r.error);
  if (r.value?.helperMayReply) await askSupportHelper(chatId);
  return reload(chatId);
};

const act = async (chatId: string, step: string): Promise<WriteResult<SupportChatWithMessages>> => {
  const r = await call<null>(`/support/chats/${id(chatId)}/${step}`, { body: {} });
  return r.ok ? reload(chatId) : fail(r.error);
};
export const askForPerson: typeof Mock.askForPerson = (_claimed, chatId) => act(chatId, 'ask-for-person');
export const handBackToHelper: typeof Mock.handBackToHelper = (_claimed, chatId) => act(chatId, 'hand-back');
export const closeSupportChat: typeof Mock.closeSupportChat = (_claimed, chatId) => act(chatId, 'close');

export const supportInbox: typeof Mock.supportInbox = async () => {
  const r = await call<ChatRow[]>('/support/inbox');
  if (!r.ok) return null;
  return (r.value ?? []).map(toChat)
    .sort((a, b) => Number(b.wantsPerson && b.status === 'open') - Number(a.wantsPerson && a.status === 'open'));
};

interface BugRow { id: string; reporter_id: string | null; conversation_id: string | null; what_happened: string; where_seen: string; device: string; steps: string; filed_by_helper: boolean; status: BugStatus; staff_note: string; created_at: string; reporter: { display_name: string } | null; screenshots?: string[] }
const toBug = (r: BugRow): BugReport => ({
  id: r.id, reporterId: r.reporter_id, reporterName: r.reporter?.display_name ?? null, chatId: r.conversation_id, whatHappened: r.what_happened, whereSeen: r.where_seen,
  device: r.device, steps: r.steps, filedByHelper: r.filed_by_helper, status: r.status, staffNote: r.staff_note, createdAt: r.created_at,
  screenshots: r.screenshots ?? [],
});
const oneBug = async (bugId: string): Promise<BugReport | null> => {
  const r = await call<BugRow | null>(`/bug-reports/${id(bugId)}`);
  return r.ok && r.value ? toBug(r.value) : null;
};

export const fileBugReport: typeof Mock.fileBugReport = async (_claimed, input) => {
  const r = await call<string>('/bug-reports', {
    body: { what_happened: input.whatHappened, where_seen: input.whereSeen, device: input.device, steps: input.steps, conversation: input.chatId ?? null, screenshot: null, screenshots: input.screenshots ?? [] },
  });
  if (!r.ok) return fail(r.error);
  const bug = await oneBug(r.value);
  return bug ? { ok: true, value: bug } : fail('The report was sent, but couldn’t be shown.');
};

export const listBugReports: typeof Mock.listBugReports = async () => {
  const r = await call<BugRow[]>('/bug-reports');
  return r.ok ? (r.value ?? []).map(toBug) : [];
};

export const setBugReportStatus: typeof Mock.setBugReportStatus = async (_claimed, bugId, status, note) => {
  const r = await call<null>(`/bug-reports/${id(bugId)}/status`, { body: { status, note: note ?? null } });
  if (!r.ok) return fail(r.error);
  const bug = await oneBug(bugId);
  return bug ? { ok: true, value: bug } : fail('Bug report not found.');
};

interface SettingsRow { help_text: string; helper_name: string; helper_on: boolean; model: string; daily_reply_cap: number; monthly_reply_cap: number; member_daily_cap: number }

export const getSupportSettings: typeof Mock.getSupportSettings = async () => {
  const r = await call<SettingsRow | null>('/support/settings');
  if (!r.ok || !r.value) return null;
  const s = r.value;
  return { helpText: s.help_text, helperName: s.helper_name, helperOn: s.helper_on, model: s.model, dailyReplyCap: s.daily_reply_cap, monthlyReplyCap: s.monthly_reply_cap, memberDailyCap: s.member_daily_cap };
};

export const saveSupportSettings: typeof Mock.saveSupportSettings = async (claimed, patch: Partial<SupportSettings>) => {
  const r = await call<null>('/support/settings', { body: { settings: patch } });
  if (!r.ok) return fail(r.error);
  const next = await getSupportSettings(claimed);
  return next ? { ok: true, value: next } : fail('Saved, but the settings couldn’t be read back.');
};
