/**
 * AI guides on the real backend. The database's functions do every check (supabase/migrations/20261113140000_ai_guide_live.sql
 * and 20261113160000_custom_guides.sql); these only shape rows for the screens.
 */
import type { WriteResult } from '../profile/schema';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import type * as Mock from './mockGuide';
import {
  type Guide, type GuideChatStatus, type GuideLogEntry, type GuideOverview, type GuideProfile, type GuideSettings, guideProblems, guideSettingsProblems,
} from './types';

export { GUIDE_ADMIN_ONLY } from './mockGuide';

const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [message ?? 'That didn’t work. Try again.'] });
type Pic = { url?: string; path?: string } | null;
const still = (alt: string, avatar: Pic, from = '#3a2f5c') => ({ from, to: '#0b0b0d', alt, src: pictureSrc(avatar) });

interface OverviewRow { settings: Record<string, unknown>; today: GuideOverview['today']; queued: number; spendThisMonth: number }
const toSettings = (s: Record<string, unknown>): GuideSettings => ({
  guideOn: Boolean(s.guide_on), dailyPostCap: Number(s.daily_post_cap), dailyMessageCap: Number(s.daily_message_cap), dailyEmailCap: Number(s.daily_email_cap),
  memberMessageWeekCap: Number(s.member_message_week_cap), memberEmailWeekCap: Number(s.member_email_week_cap), memberEmailMonthCap: Number(s.member_email_month_cap),
  emailsOn: Boolean(s.emails_on), monthlySpendLimitUsd: Number(s.monthly_spend_limit_usd), chatDailyLimit: Number(s.chat_daily_limit),
  chatRetentionDays: Number(s.chat_retention_days), siteUrl: String(s.site_url),
});

export const guideOverview: typeof Mock.guideOverview = async () => {
  const { data, error } = await supabase().rpc('guide_overview');
  if (error || !data) return null;
  const r = data as OverviewRow;
  return { settings: toSettings(r.settings), today: { ...r.today, chats: Number(r.today.chats ?? 0) }, queued: Number(r.queued), spendThisMonth: Number(r.spendThisMonth) };
};

export const saveGuideSettings: typeof Mock.saveGuideSettings = async (claimed, patch) => {
  const problems = guideSettingsProblems(patch);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('save_guide_settings', { settings: patch });
  if (error) return fail(error.message);
  const o = await guideOverview(claimed);
  return o ? { ok: true, value: o } : fail();
};

type GuideRow = Omit<Guide, 'avatar'> & { avatar: Pic };
export const listGuides: typeof Mock.listGuides = async () => {
  const { data, error } = await supabase().rpc('guides_admin');
  if (error || !Array.isArray(data)) return null;
  return (data as GuideRow[]).map((g) => ({ ...g, skills: Array.isArray(g.skills) ? g.skills : [], avatar: still(g.name, g.avatar) }));
};

export const saveGuide: typeof Mock.saveGuide = async (_claimed, id, patch) => {
  const problems = guideProblems(patch, id === null);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await supabase().rpc('save_guide', { guide: id, settings: patch });
  return error ? fail(error.message) : { ok: true, value: String(data) };
};

interface LogRow { id: number; at: string; feature: GuideLogEntry['feature']; action: GuideLogEntry['action']; trigger: string; summary: string;
  guide: { name: string } | null; member: { id: string; handle: string; displayName: string; avatar: Pic } | null }

export const guideLog: typeof Mock.guideLog = async (_claimed, limit = 100) => {
  const { data, error } = await supabase().rpc('guide_log_lines', { max_lines: limit });
  if (error || !Array.isArray(data)) return null;
  return (data as LogRow[]).map((r) => ({
    id: String(r.id), at: r.at, feature: r.feature, action: r.action, trigger: r.trigger, summary: r.summary, guideName: r.guide?.name ?? null,
    member: r.member ? { id: r.member.id, handle: r.member.handle, displayName: r.member.displayName, avatar: still(r.member.displayName, r.member.avatar, '#2a2118') } : null,
  }));
};

export const requestGuideNote: typeof Mock.requestGuideNote = async (_claimed, memberId, note) => {
  const { error } = await supabase().rpc('guide_request_note', { member: memberId, note });
  return error ? fail(error.message) : { ok: true, value: true };
};

export const unsubscribeGuideEmails: typeof Mock.unsubscribeGuideEmails = async (token) => {
  const { data, error } = await supabase().rpc('unsubscribe_guide_emails', { token });
  return !error && data === true;
};

type ProfileRow = Omit<GuideProfile, 'avatar'> & { avatar: Pic };
export const guideProfile: typeof Mock.guideProfile = async (claimed, handle) => {
  if (!claimed.member) return null;
  const { data, error } = await supabase().rpc('guide_profile', { handle });
  if (error || !data) return null;
  const r = data as ProfileRow;
  return { ...r, avatar: still(r.displayName, r.avatar) };
};

/** Stores the member's message, then asks the guide-chat function to answer it now (the scheduled job answers later otherwise). */
export const chatWithGuide: typeof Mock.chatWithGuide = async (_claimed, guideProfileId, body) => {
  const { data, error } = await supabase().rpc('guide_chat_send', { guide_profile: guideProfileId, body });
  if (error) return fail(error.message);
  const r = data as { status: GuideChatStatus; conversationId?: string; jobId?: number };
  if (r.status !== 'sent') return { ok: true, value: { status: r.status } };
  const answer = await supabase().functions.invoke('guide-chat', { body: { jobId: r.jobId } }).catch(() => ({ error: true }));
  return { ok: true, value: { status: 'sent', conversationId: r.conversationId, ...(answer.error ? { replyNote: 'The guide couldn’t answer just now. It will reply here when it can.' } : {}) } };
};

export const resetDemoGuide: typeof Mock.resetDemoGuide = () => {};

// Guide memory lives only on the Cloudflare data service (migration 0032); Supabase has none.
export const guideMemory: typeof Mock.guideMemory = async () => ({ on: false, notes: [] });
export const forgetGuideMemory: typeof Mock.forgetGuideMemory = async () => ({ ok: true, value: 0 });
