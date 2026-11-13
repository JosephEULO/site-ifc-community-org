/** The AI Community Guide (milestone 9b, plan section 2l). */
import type { MockStill } from '../types';
import type { MemberCard } from '../collab/types';

/** The guide's account: fixed by the migration (supabase/migrations/20261113140000_ai_guide_live.sql). */
export const GUIDE_PROFILE_ID = 'a1de0000-0000-4000-8000-000000000001';
/** Same default as the support helper's model (support_settings.model); each keeps its own setting. */
export const GUIDE_DEFAULT_MODEL = 'claude-haiku-5-5';
export const GUIDE_NOT_CONNECTED = 'Not connected yet: the AI provider. Add its key in Admin, API keys (a server secret works too). The guide writes nothing until then and until you switch it on.';

export interface GuideSettings {
  guideOn: boolean;
  tone: string;
  welcomeOn: boolean;
  introductionsOn: boolean;
  startersOn: boolean;
  nudgesOn: boolean;
  milestonesOn: boolean;
  repliesOn: boolean;
  nudgeAfterHours: number;
  introductionsPerWeek: number;
  startersPerWeek: number;
  dailyPostCap: number;
  dailyMessageCap: number;
  dailyEmailCap: number;
  memberMessageWeekCap: number;
  memberEmailWeekCap: number;
  memberEmailMonthCap: number;
  emailsOn: boolean;
  welcomeEmailOn: boolean;
  checkinEmailOn: boolean;
  checkinAfterDays: number;
  monthlySpendLimitUsd: number;
  model: string;
  siteUrl: string;
}

export const DEFAULT_GUIDE_SETTINGS: GuideSettings = {
  guideOn: false, tone: 'Warm, encouraging and brief. Never pushy.',
  welcomeOn: true, introductionsOn: true, startersOn: true, nudgesOn: true, milestonesOn: true, repliesOn: true,
  nudgeAfterHours: 24, introductionsPerWeek: 5, startersPerWeek: 3,
  dailyPostCap: 20, dailyMessageCap: 20, dailyEmailCap: 50,
  memberMessageWeekCap: 1, memberEmailWeekCap: 1, memberEmailMonthCap: 3,
  emailsOn: true, welcomeEmailOn: true, checkinEmailOn: true, checkinAfterDays: 30,
  monthlySpendLimitUsd: 20, model: GUIDE_DEFAULT_MODEL, siteUrl: 'https://community.theindiefilmcollective.org',
};

export interface GuideOverview {
  settings: GuideSettings;
  name: string;
  handle: string;
  avatar?: MockStill;
  spaceIds: string[];
  today: { posts: number; messages: number; emails: number };
  queued: number;
  spendThisMonth: number;
}

export type GuideSettingsPatch = Partial<GuideSettings> & { name?: string; spaceIds?: string[] };

export type GuideLogAction = 'post' | 'comment' | 'message' | 'email' | 'support_reply' | 'skipped' | 'refused' | 'failed' | 'note_requested';
export interface GuideLogEntry {
  id: string;
  at: string;
  feature: 'guide' | 'support';
  action: GuideLogAction;
  trigger: string;
  member: MemberCard | null;
  summary: string;
}

export const LOG_ACTION_LABELS: Record<GuideLogAction, string> = {
  post: 'Posted', comment: 'Commented', message: 'Sent a message', email: 'Queued an email', support_reply: 'Support reply',
  skipped: 'Skipped', refused: 'Words refused', failed: 'Failed', note_requested: 'Note requested',
};

export const TRIGGER_LABELS: Record<string, string> = {
  welcome: 'Welcome', introduction: 'Introduction', starter: 'Conversation starter', nudge: 'Unanswered question', milestone: 'Milestone',
  reply: 'Reply', welcome_email: 'Welcome email', checkin_email: 'Check-in email', note_email: 'Note from you', support_chat: 'Support chat',
};

/** Problems with a settings change, matching the database's checks on guide_settings. */
export function guideSettingsProblems(p: GuideSettingsPatch): string[] {
  const out: string[] = [];
  const range = (v: number | undefined, lo: number, hi: number, what: string) => {
    if (v !== undefined && (!Number.isInteger(v) || v < lo || v > hi)) out.push(`${what} must be a whole number from ${lo} to ${hi}.`);
  };
  if (p.name !== undefined && (p.name.trim().length < 2 || p.name.trim().length > 40)) out.push('Give the guide a name of 2 to 40 characters.');
  if (p.tone !== undefined && (p.tone.trim().length < 1 || p.tone.length > 300)) out.push('Describe the tone in up to 300 characters.');
  range(p.nudgeAfterHours, 1, 168, 'Hours before a nudge');
  range(p.introductionsPerWeek, 0, 100, 'Introductions a week');
  range(p.startersPerWeek, 0, 21, 'Conversation starters a week');
  range(p.dailyPostCap, 0, 500, 'Posts a day');
  range(p.dailyMessageCap, 0, 500, 'Messages a day');
  range(p.dailyEmailCap, 0, 5000, 'Emails a day');
  range(p.memberMessageWeekCap, 0, 20, 'Messages a week per member');
  range(p.memberEmailWeekCap, 0, 7, 'Emails a week per member');
  range(p.memberEmailMonthCap, 0, 31, 'Emails a month per member');
  range(p.checkinAfterDays, 7, 365, 'Days away before a check-in');
  if (p.monthlySpendLimitUsd !== undefined && !(p.monthlySpendLimitUsd >= 0 && p.monthlySpendLimitUsd <= 10000)) out.push('The monthly spend limit must be from $0 to $10,000.');
  if (p.model !== undefined && !/^claude-[a-z0-9.-]{3,60}$/.test(p.model)) out.push('Choose a Claude model, for example claude-haiku-5-5.');
  return out;
}
