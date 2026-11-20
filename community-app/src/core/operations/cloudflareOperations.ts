/**
 * Support chats, the support team's inbox and settings, the Help page text and bug reports on the Cloudflare data
 * service (VITE_BACKEND=cloudflare). The data service ports 20261113110000_admin_operations.sql one for one
 * (data-worker/src/modules/support.js), with the same read rules on the support tables, and answers in the shapes the
 * Supabase functions and table reads did, so these map rows exactly as ./supabaseOperations.ts.
 *
 * The rest of the operations door (the trash, member invites, site health, retention, upkeep and client errors) moves
 * in a later piece.
 *
 * The AI support helper (the support-helper Edge Function) hasn't moved to Cloudflare yet. The Supabase twin asks it to
 * answer after a member writes; this twin skips that step and never calls Supabase, so a member's message waits for the
 * support team.
 */
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type * as Mock from './mockOperations';
import type { BugReport, BugStatus, SupportChat, SupportChatWithMessages, SupportMessage, SupportSettings } from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors.length ? e.errors : ['Something went wrong.'] });
const id = (s: string) => encodeURIComponent(s);

// Support -------------------------------------------------------------------------------------------------------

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
  // On Supabase the support-helper Edge Function is asked to answer here. It hasn't moved to Cloudflare yet: skipped.
  return reload(r.value);
};

export const sendSupportMessage: typeof Mock.sendSupportMessage = async (_claimed, chatId, text) => {
  const r = await call<{ helperMayReply?: boolean }>(`/support/chats/${id(chatId)}/messages`, { body: { body: text } });
  if (!r.ok) return fail(r.error);
  // On Supabase the helper is asked to answer when helperMayReply is true. It hasn't moved to Cloudflare yet: skipped.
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

interface BugRow { id: string; reporter_id: string | null; conversation_id: string | null; what_happened: string; where_seen: string; device: string; steps: string; filed_by_helper: boolean; status: BugStatus; staff_note: string; created_at: string; reporter: { display_name: string } | null }
const toBug = (r: BugRow): BugReport => ({
  id: r.id, reporterId: r.reporter_id, reporterName: r.reporter?.display_name ?? null, chatId: r.conversation_id, whatHappened: r.what_happened, whereSeen: r.where_seen,
  device: r.device, steps: r.steps, filedByHelper: r.filed_by_helper, status: r.status, staffNote: r.staff_note, createdAt: r.created_at,
});
const oneBug = async (bugId: string): Promise<BugReport | null> => {
  const r = await call<BugRow | null>(`/bug-reports/${id(bugId)}`);
  return r.ok && r.value ? toBug(r.value) : null;
};

export const fileBugReport: typeof Mock.fileBugReport = async (_claimed, input) => {
  const r = await call<string>('/bug-reports', {
    body: { what_happened: input.whatHappened, where_seen: input.whereSeen, device: input.device, steps: input.steps, conversation: input.chatId ?? null, screenshot: null },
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
