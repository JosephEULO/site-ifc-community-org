/**
 * AI guides on the Cloudflare data service (VITE_BACKEND=cloudflare, piece 9 of App-Switch-Map.md). The data service
 * ports 20261113140000_ai_guide_live.sql and 20261113160000_custom_guides.sql one for one (data-worker/src/modules/guides.js)
 * and answers in the shapes the Supabase functions returned, so these shape rows exactly as ./supabaseGuide.ts.
 *
 * What differs from the Supabase twin: a member's chat message is answered by the data service's own stand-in for the
 * guide-chat function (POST /guide/chat/answer, ./cloudflareGuideChat.ts), never by Supabase.
 */
import { call, type DataError } from '../api/cloudflareClient';
import { pictureSrc } from '../api/supabaseApi';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockGuide';
import { askGuideToAnswer } from './cloudflareGuideChat';
import {
  type Guide, type GuideChatStatus, type GuideLogEntry, type GuideMemory, type GuideOverview, type GuideProfile, type GuideSettings, guideProblems, guideSettingsProblems,
} from './types';

export { GUIDE_ADMIN_ONLY } from './mockGuide';

const fail = <T,>(e?: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e?.errors.length ? e.errors : ['That didn’t work. Try again.'] });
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
  const r = await call<OverviewRow | null>('/guide/overview');
  if (!r.ok || !r.value) return null;
  const o = r.value;
  return { settings: toSettings(o.settings), today: { ...o.today, chats: Number(o.today.chats ?? 0) }, queued: Number(o.queued), spendThisMonth: Number(o.spendThisMonth) };
};

export const saveGuideSettings: typeof Mock.saveGuideSettings = async (claimed, patch) => {
  const problems = guideSettingsProblems(patch);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<null>('/guide/settings', { body: { settings: patch } });
  if (!r.ok) return fail(r.error);
  const o = await guideOverview(claimed);
  return o ? { ok: true, value: o } : fail();
};

type GuideRow = Omit<Guide, 'avatar'> & { avatar: Pic };
export const listGuides: typeof Mock.listGuides = async () => {
  const r = await call<GuideRow[]>('/guides');
  if (!r.ok || !Array.isArray(r.value)) return null;
  return r.value.map((g) => ({ ...g, skills: Array.isArray(g.skills) ? g.skills : [], avatar: still(g.name, g.avatar) }));
};

export const saveGuide: typeof Mock.saveGuide = async (_claimed, id, patch) => {
  const problems = guideProblems(patch, id === null);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>('/guides', { body: { guide: id, settings: patch } });
  return r.ok ? { ok: true, value: String(r.value) } : fail(r.error);
};

interface LogRow { id: number; at: string; feature: GuideLogEntry['feature']; action: GuideLogEntry['action']; trigger: string; summary: string;
  guide: { name: string } | null; member: { id: string; handle: string; displayName: string; avatar: Pic } | null }

export const guideLog: typeof Mock.guideLog = async (_claimed, limit = 100) => {
  const r = await call<LogRow[]>(`/guide/log?max=${encodeURIComponent(String(limit))}`);
  if (!r.ok || !Array.isArray(r.value)) return null;
  return r.value.map((l) => ({
    id: String(l.id), at: l.at, feature: l.feature, action: l.action, trigger: l.trigger, summary: l.summary, guideName: l.guide?.name ?? null,
    member: l.member ? { id: l.member.id, handle: l.member.handle, displayName: l.member.displayName, avatar: still(l.member.displayName, l.member.avatar, '#2a2118') } : null,
  }));
};

export const requestGuideNote: typeof Mock.requestGuideNote = async (_claimed, memberId, note) => {
  const r = await call<number>('/guide/note', { body: { member: memberId, note } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};

export const unsubscribeGuideEmails: typeof Mock.unsubscribeGuideEmails = async (token) => {
  const r = await call<boolean>('/guide/unsubscribe', { body: { token } });
  return r.ok && r.value === true;
};

type ProfileRow = Omit<GuideProfile, 'avatar'> & { avatar: Pic };
export const guideProfile: typeof Mock.guideProfile = async (claimed, handle) => {
  if (!claimed.member) return null;
  const r = await call<ProfileRow | null>(`/guide/profile/${encodeURIComponent(handle)}`);
  if (!r.ok || !r.value) return null;
  return { ...r.value, avatar: still(r.value.displayName, r.value.avatar) };
};

/** Stores the member's message, then asks the data service to answer it now (the job runner answers later otherwise). */
export const chatWithGuide: typeof Mock.chatWithGuide = async (_claimed, guideProfileId, body) => {
  const r = await call<{ status: GuideChatStatus; conversationId?: string; jobId?: number }>('/guide/chat', { body: { guide_profile: guideProfileId, body } });
  if (!r.ok) return fail(r.error);
  if (r.value.status !== 'sent') return { ok: true, value: { status: r.value.status } };
  const answered = await askGuideToAnswer(r.value.jobId);
  return { ok: true, value: { status: 'sent', conversationId: r.value.conversationId, ...(answered ? {} : { replyNote: 'The guide couldn’t answer just now. It will reply here when it can.' }) } };
};

export const resetDemoGuide: typeof Mock.resetDemoGuide = () => {};

/** GET /guide/memory/:id: the notes a guide keeps about you (none when it can't be read). */
export const guideMemory: typeof Mock.guideMemory = async (_claimed, guideProfileId) => {
  const r = await call<GuideMemory>(`/guide/memory/${encodeURIComponent(guideProfileId)}`);
  return r.ok && r.value && Array.isArray(r.value.notes) ? { on: Boolean(r.value.on), notes: r.value.notes } : { on: false, notes: [] };
};

/** POST /guide/memory/forget: clears one note, or all of one guide's notes about you. */
export const forgetGuideMemory: typeof Mock.forgetGuideMemory = async (_claimed, target) => {
  const r = await call<{ ok: boolean; cleared: number }>('/guide/memory/forget', { body: target });
  return r.ok ? { ok: true, value: Number(r.value.cleared ?? 0) } : fail(r.error);
};
