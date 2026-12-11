/**
 * The real backend for admin and operations (milestone 7), behind the same signatures as ./mockOperations.ts. Who you
 * are comes from the Supabase session, and the database decides (supabase/migrations/20261113110000_admin_operations.sql).
 * The support helper's answers come from the support-helper Edge Function (Claude, once it's connected).
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  DEFAULT_RETENTION, type BugInput, type BugReport, type BugStatus, type ClientErrorInput, type HelpPage, type MemberInviteRow, type RetentionSettings,
  type SiteHealth, type SupportChat, type SupportChatWithMessages, type SupportMessage, type SupportSettings, type TrashEntry, type TrashKind,
} from './types';

export const DEMO_HELPER_LABEL = '';
export const demoHelperLabel = () => '';
export const ONLY_SUPER_ADMIN = 'Only the Super Admin can do that.';
export const ONLY_SUPPORT_TEAM = 'Only the support team can do that.';

const fail = <T,>(error: PostgrestError | null | string): WriteResult<T> =>
  ({ ok: false, errors: [typeof error === 'string' ? error : /row-level security/i.test(error?.message ?? '') ? "You can't do that here." : error?.message ?? 'Something went wrong.'] });

export function resetDemoOperations() { /* nothing to reset on the live site */ }
export function demoHelperAnswer(): { text: string; wantsPerson: boolean } { return { text: '', wantsPerson: false }; }

// The trash ---------------------------------------------------------------------------------------------------

interface TrashRow { id: string; kind: TrashKind; item_id: string; label: string; note: string | null; trashed_at: string; purge_after: string; trasher: { display_name: string } | null }
const toTrash = (r: TrashRow): TrashEntry => ({ id: r.id, kind: r.kind, itemId: r.item_id, label: r.label, note: r.note, trashedAt: r.trashed_at, purgeAfter: r.purge_after, trashedByName: r.trasher?.display_name ?? null });
const TRASH_SELECT = 'id, kind, item_id, label, note, trashed_at, purge_after, trasher:profiles!trash_items_trashed_by_fkey(display_name)';

export async function listTrash(_claimed: Viewer): Promise<TrashEntry[] | null> {
  const { data, error } = await supabase().from('trash_items').select(TRASH_SELECT).is('restored_at', null).is('purged_at', null).order('trashed_at', { ascending: false });
  return error ? null : (data as unknown as TrashRow[]).map(toTrash);
}

export async function trashItem(_claimed: Viewer, kind: TrashKind, id: string, note?: string): Promise<WriteResult<TrashEntry>> {
  const { data: entry, error } = await supabase().rpc('trash_item', { kind, item: id, note: note?.trim() || null });
  if (error) return fail(error);
  const { data, error: readError } = await supabase().from('trash_items').select(TRASH_SELECT).eq('id', entry as string).single();
  return readError || !data ? fail(readError) : { ok: true, value: toTrash(data as unknown as TrashRow) };
}

export async function restoreItem(_claimed: Viewer, entryId: string): Promise<WriteResult<null>> {
  const { error } = await supabase().rpc('restore_item', { entry: entryId });
  return error ? fail(error) : { ok: true, value: null };
}

export async function purgeItem(_claimed: Viewer, entryId: string): Promise<WriteResult<null>> {
  const { error } = await supabase().rpc('purge_item', { entry: entryId });
  return error ? fail(error) : { ok: true, value: null };
}

// Member invites ----------------------------------------------------------------------------------------------

interface InviteRow { profile_id: string; created_at: string; expires_at: string | null; send_count: number; accepted_at: string | null; cancelled_at: string | null; member: { display_name: string; handle: string } | null }

export function inviteStatusOf(r: Pick<InviteRow, 'accepted_at' | 'cancelled_at' | 'expires_at' | 'send_count'>, nowIso = new Date().toISOString()): MemberInviteRow['status'] {
  if (r.accepted_at) return 'accepted';
  if (r.cancelled_at) return 'cancelled';
  if (r.expires_at && r.expires_at < nowIso) return 'expired';
  return r.send_count > 0 ? 'sent' : 'waiting';
}

export async function listMemberInvites(_claimed: Viewer): Promise<MemberInviteRow[] | null> {
  const { data, error } = await supabase().from('member_invites')
    .select('profile_id, created_at, expires_at, send_count, accepted_at, cancelled_at, member:profiles!member_invites_profile_id_fkey(display_name, handle)')
    .order('created_at', { ascending: false });
  if (error) return null;
  return (data as unknown as InviteRow[]).map((r) => ({
    memberId: r.profile_id, name: r.member?.display_name ?? 'Member (in the trash)', handle: r.member?.handle ?? '', status: inviteStatusOf(r),
    sentCount: r.send_count, createdAt: r.created_at, expiresAt: r.expires_at,
  }));
}

export async function resendMemberInvite(_claimed: Viewer, memberId: string): Promise<WriteResult<null>> {
  const { error } = await supabase().rpc('resend_member_invite', { member: memberId });
  return error ? fail(error) : { ok: true, value: null };
}

export async function cancelMemberInvite(_claimed: Viewer, memberId: string): Promise<WriteResult<null>> {
  const { error } = await supabase().rpc('cancel_member_invite', { member: memberId });
  return error ? fail(error) : { ok: true, value: null };
}

/** Opens an invite link: the server checks the code, then the browser signs in with the one-time token it returns. */
export async function acceptMemberInvite(code: string): Promise<WriteResult<null>> {
  const { data, error } = await supabase().functions.invoke('accept-invite', { body: { code } });
  if (error || !data?.tokenHash) {
    let message = 'This invite link isn’t valid. Ask for a new one.';
    try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; } catch { /* keep the plain message */ }
    return { ok: false, errors: [message] };
  }
  const { error: otpError } = await supabase().auth.verifyOtp({ token_hash: data.tokenHash, type: 'magiclink' });
  return otpError ? { ok: false, errors: ['You couldn’t be signed in just now. Try the link again in a minute.'] } : { ok: true, value: null };
}

// Site health and retention -----------------------------------------------------------------------------------

export async function reportClientError(input: ClientErrorInput): Promise<void> {
  await supabase().rpc('report_client_error', {
    message: input.message, stack: input.stack ?? null, page: input.page ?? null, browser: input.browser ?? null, app_version: input.appVersion ?? null,
  });
}

interface RetentionRow { notifications_read_days: number; notifications_unread_days: number; emails_days: number; support_days: number; bug_reports_days: number; client_errors_days: number; stripe_events_days: number; audit_days: number | null }
export const toRetention = (r: RetentionRow | null | undefined): RetentionSettings => (r ? {
  notificationsReadDays: r.notifications_read_days, notificationsUnreadDays: r.notifications_unread_days, emailsDays: r.emails_days, supportDays: r.support_days,
  bugReportsDays: r.bug_reports_days, clientErrorsDays: r.client_errors_days, stripeEventsDays: r.stripe_events_days, auditDays: r.audit_days,
} : { ...DEFAULT_RETENTION });

export function toSiteHealth(h: Record<string, unknown>): SiteHealth {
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

export async function getSiteHealth(_claimed: Viewer): Promise<SiteHealth | null> {
  const { data, error } = await supabase().rpc('site_health');
  return error || !data ? null : toSiteHealth(data as Record<string, unknown>);
}

export async function saveRetentionSettings(_claimed: Viewer, patch: Partial<RetentionSettings>): Promise<WriteResult<RetentionSettings>> {
  const { error } = await supabase().rpc('save_retention_settings', { settings: patch });
  if (error) return fail(error);
  const { data } = await supabase().from('retention_settings').select('*').single();
  return { ok: true, value: toRetention(data as RetentionRow) };
}

export async function runUpkeepNow(_claimed: Viewer): Promise<WriteResult<Record<string, number>>> {
  const { data, error } = await supabase().rpc('run_retention');
  return error ? fail(error) : { ok: true, value: data as Record<string, number> };
}

// Support -------------------------------------------------------------------------------------------------------

export async function getHelpPage(): Promise<HelpPage> {
  const { data } = await supabase().rpc('help_page');
  const d = (data ?? {}) as Partial<HelpPage>;
  return { helpText: d.helpText ?? '', helperName: d.helperName ?? 'Support helper', helperOn: Boolean(d.helperOn) };
}

interface ChatRow { id: string; member_id: string; subject: string; status: 'open' | 'closed'; helper_paused: boolean; wants_person: boolean; created_at: string; last_message_at: string; member: { display_name: string } | null }
const CHAT_SELECT = 'id, member_id, subject, status, helper_paused, wants_person, created_at, last_message_at, member:profiles!support_conversations_member_id_fkey(display_name)';
const toChat = (r: ChatRow): SupportChat => ({
  id: r.id, memberId: r.member_id, memberName: r.member?.display_name ?? 'Member', subject: r.subject, status: r.status, helperPaused: r.helper_paused,
  wantsPerson: r.wants_person, createdAt: r.created_at, lastMessageAt: r.last_message_at,
});
interface MessageRow { id: number; author_kind: SupportMessage['kind']; body: string; created_at: string; author: { display_name: string } | null }
const toMessage = (r: MessageRow): SupportMessage => ({ id: String(r.id), kind: r.author_kind, authorName: r.author?.display_name ?? null, body: r.body, createdAt: r.created_at });

export async function listMySupportChats(_claimed: Viewer): Promise<SupportChat[]> {
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return [];
  const { data } = await supabase().from('support_conversations').select(CHAT_SELECT).eq('member_id', auth.user.id).order('last_message_at', { ascending: false });
  return ((data ?? []) as unknown as ChatRow[]).map(toChat);
}

export async function getSupportChat(_claimed: Viewer, id: string): Promise<SupportChatWithMessages | null> {
  const [{ data: chat }, { data: messages }] = await Promise.all([
    supabase().from('support_conversations').select(CHAT_SELECT).eq('id', id).maybeSingle(),
    supabase().from('support_messages').select('id, author_kind, body, created_at, author:profiles!support_messages_author_id_fkey(display_name)').eq('conversation_id', id).order('id'),
  ]);
  if (!chat) return null;
  return { ...toChat(chat as unknown as ChatRow), messages: ((messages ?? []) as unknown as MessageRow[]).map(toMessage) };
}

/** Asks the support-helper function to answer (it decides whether it may). A failure leaves the chat as it is. */
async function askHelper(conversationId: string) {
  try { await supabase().functions.invoke('support-helper', { body: { conversationId } }); } catch { /* the chat still has the member's message */ }
}

async function reload(id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const chat = await getSupportChat({} as Viewer, id);
  return chat ? { ok: true, value: chat } : fail('Chat not found.');
}

export async function startSupportChat(_claimed: Viewer, text: string): Promise<WriteResult<SupportChatWithMessages>> {
  const { data: id, error } = await supabase().rpc('start_support_conversation', { first_message: text, subject: '' });
  if (error) return fail(error);
  await askHelper(id as string);
  return reload(id as string);
}

export async function sendSupportMessage(_claimed: Viewer, id: string, text: string): Promise<WriteResult<SupportChatWithMessages>> {
  const { data, error } = await supabase().rpc('send_support_message', { conversation: id, body: text });
  if (error) return fail(error);
  if ((data as { helperMayReply?: boolean })?.helperMayReply) await askHelper(id);
  return reload(id);
}

export async function askForPerson(_claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const { error } = await supabase().rpc('ask_for_person', { conversation: id });
  return error ? fail(error) : reload(id);
}

export async function handBackToHelper(_claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const { error } = await supabase().rpc('hand_back_to_helper', { conversation: id });
  return error ? fail(error) : reload(id);
}

export async function closeSupportChat(_claimed: Viewer, id: string): Promise<WriteResult<SupportChatWithMessages>> {
  const { error } = await supabase().rpc('close_support_conversation', { conversation: id });
  return error ? fail(error) : reload(id);
}

export async function supportInbox(_claimed: Viewer): Promise<SupportChat[] | null> {
  const { data, error } = await supabase().from('support_conversations').select(CHAT_SELECT).order('last_message_at', { ascending: false }).limit(200);
  if (error) return null;
  return ((data ?? []) as unknown as ChatRow[]).map(toChat)
    .sort((a, b) => Number(b.wantsPerson && b.status === 'open') - Number(a.wantsPerson && a.status === 'open'));
}

interface BugRow { id: string; reporter_id: string | null; conversation_id: string | null; what_happened: string; where_seen: string; device: string; steps: string; filed_by_helper: boolean; status: BugStatus; staff_note: string; created_at: string; reporter: { display_name: string } | null }
const BUG_SELECT = '*, reporter:profiles!bug_reports_reporter_id_fkey(display_name)';
const toBug = (r: BugRow): BugReport => ({
  id: r.id, reporterId: r.reporter_id, reporterName: r.reporter?.display_name ?? null, chatId: r.conversation_id, whatHappened: r.what_happened, whereSeen: r.where_seen,
  device: r.device, steps: r.steps, filedByHelper: r.filed_by_helper, status: r.status, staffNote: r.staff_note, createdAt: r.created_at,
});

export async function fileBugReport(_claimed: Viewer, input: BugInput): Promise<WriteResult<BugReport>> {
  const { data: id, error } = await supabase().rpc('file_bug_report', {
    what_happened: input.whatHappened, where_seen: input.whereSeen, device: input.device, steps: input.steps, conversation: input.chatId ?? null, screenshot: null,
  });
  if (error) return fail(error);
  const { data } = await supabase().from('bug_reports').select(BUG_SELECT).eq('id', id as string).single();
  return data ? { ok: true, value: toBug(data as unknown as BugRow) } : fail('The report was sent, but couldn’t be shown.');
}

export async function listBugReports(_claimed: Viewer): Promise<BugReport[]> {
  const { data } = await supabase().from('bug_reports').select(BUG_SELECT).order('created_at', { ascending: false }).limit(200);
  return ((data ?? []) as unknown as BugRow[]).map(toBug);
}

export async function setBugReportStatus(_claimed: Viewer, id: string, status: BugStatus, note?: string): Promise<WriteResult<BugReport>> {
  const { error } = await supabase().rpc('set_bug_report_status', { report: id, status, note: note ?? null });
  if (error) return fail(error);
  const { data } = await supabase().from('bug_reports').select(BUG_SELECT).eq('id', id).single();
  return data ? { ok: true, value: toBug(data as unknown as BugRow) } : fail('Bug report not found.');
}

interface SettingsRow { help_text: string; helper_name: string; helper_on: boolean; model: string; daily_reply_cap: number; monthly_reply_cap: number; member_daily_cap: number }

export async function getSupportSettings(_claimed: Viewer): Promise<SupportSettings | null> {
  const { data, error } = await supabase().from('support_settings').select('*').maybeSingle();
  if (error || !data) return null;
  const r = data as SettingsRow;
  return { helpText: r.help_text, helperName: r.helper_name, helperOn: r.helper_on, model: r.model, dailyReplyCap: r.daily_reply_cap, monthlyReplyCap: r.monthly_reply_cap, memberDailyCap: r.member_daily_cap };
}

export async function saveSupportSettings(claimed: Viewer, patch: Partial<SupportSettings>): Promise<WriteResult<SupportSettings>> {
  const { error } = await supabase().rpc('save_support_settings', { settings: patch });
  if (error) return fail(error);
  const next = await getSupportSettings(claimed);
  return next ? { ok: true, value: next } : fail('Saved, but the settings couldn’t be read back.');
}
