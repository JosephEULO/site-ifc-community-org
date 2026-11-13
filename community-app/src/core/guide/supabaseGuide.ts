/**
 * The AI Community Guide (milestone 9b) on the real backend. The database's functions do every check
 * (supabase/migrations/20261113140000_ai_guide_live.sql); these only shape rows for the screens.
 */
import type { WriteResult } from '../profile/schema';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import type * as Mock from './mockGuide';
import { type GuideLogEntry, type GuideOverview, type GuideSettings, guideSettingsProblems } from './types';

export { GUIDE_ADMIN_ONLY } from './mockGuide';

const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [message ?? 'That didn’t work. Try again.'] });

interface OverviewRow {
  settings: Record<string, unknown>;
  guide: { id: string; handle: string; displayName: string; avatar: { url?: string; path?: string } | null };
  spaceIds: string[]; today: GuideOverview['today']; queued: number; spendThisMonth: number;
}
const toSettings = (s: Record<string, unknown>): GuideSettings => ({
  guideOn: Boolean(s.guide_on), tone: String(s.tone ?? ''), welcomeOn: Boolean(s.welcome_on), introductionsOn: Boolean(s.introductions_on),
  startersOn: Boolean(s.starters_on), nudgesOn: Boolean(s.nudges_on), milestonesOn: Boolean(s.milestones_on), repliesOn: Boolean(s.replies_on),
  nudgeAfterHours: Number(s.nudge_after_hours), introductionsPerWeek: Number(s.introductions_per_week), startersPerWeek: Number(s.starters_per_week),
  dailyPostCap: Number(s.daily_post_cap), dailyMessageCap: Number(s.daily_message_cap), dailyEmailCap: Number(s.daily_email_cap),
  memberMessageWeekCap: Number(s.member_message_week_cap), memberEmailWeekCap: Number(s.member_email_week_cap), memberEmailMonthCap: Number(s.member_email_month_cap),
  emailsOn: Boolean(s.emails_on), welcomeEmailOn: Boolean(s.welcome_email_on), checkinEmailOn: Boolean(s.checkin_email_on),
  checkinAfterDays: Number(s.checkin_after_days), monthlySpendLimitUsd: Number(s.monthly_spend_limit_usd), model: String(s.model), siteUrl: String(s.site_url),
});
const toOverview = (r: OverviewRow): GuideOverview => ({
  settings: toSettings(r.settings), name: r.guide.displayName, handle: r.guide.handle,
  avatar: { from: '#3a2f5c', to: '#0b0b0d', alt: r.guide.displayName, src: pictureSrc(r.guide.avatar) },
  spaceIds: r.spaceIds, today: r.today, queued: Number(r.queued), spendThisMonth: Number(r.spendThisMonth),
});

export const guideOverview: typeof Mock.guideOverview = async () => {
  const { data, error } = await supabase().rpc('guide_overview');
  return error || !data ? null : toOverview(data as OverviewRow);
};

export const saveGuideSettings: typeof Mock.saveGuideSettings = async (claimed, patch) => {
  const problems = guideSettingsProblems(patch);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('save_guide_settings', { settings: patch });
  if (error) return fail(error.message);
  const o = await guideOverview(claimed);
  return o ? { ok: true, value: o } : fail();
};

interface LogRow { id: number; at: string; feature: GuideLogEntry['feature']; action: GuideLogEntry['action']; trigger_kind: string; summary: string;
  member: { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null } | null }

export const guideLog: typeof Mock.guideLog = async (_claimed, limit = 100) => {
  const { data, error } = await supabase().from('guide_log')
    .select('id, at, feature, action, trigger_kind, summary, member:profiles!guide_log_target_profile_id_fkey(id, handle, display_name, avatar)')
    .order('at', { ascending: false }).limit(limit);
  if (error) return null;
  return ((data ?? []) as unknown as LogRow[]).map((r) => ({
    id: String(r.id), at: r.at, feature: r.feature, action: r.action, trigger: r.trigger_kind, summary: r.summary,
    member: r.member ? { id: r.member.id, handle: r.member.handle, displayName: r.member.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.member.display_name, src: pictureSrc(r.member.avatar) } } : null,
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

export const resetDemoGuide: typeof Mock.resetDemoGuide = () => {};
