/**
 * AI guides (milestone 9b, plan section 2l; custom guides, personalities and chats added 2026-11-13). The database is
 * supabase/migrations/20261113140000_ai_guide_live.sql and 20261113160000_custom_guides.sql.
 */
import type { MockStill } from '../types';
import type { MemberCard } from '../collab/types';

/** The default guide's account, fixed by the migration. */
export const GUIDE_PROFILE_ID = 'a1de0000-0000-4000-8000-000000000001';
/** The engagement guide's account, made by the custom guides migration. */
export const ENGAGEMENT_GUIDE_PROFILE_ID = 'a1de0000-0000-4000-8000-000000000002';
export const GUIDE_DEFAULT_MODEL = 'claude-haiku-5-5';
export const GUIDE_NOT_CONNECTED = 'Not connected yet: the AI provider. Add its key in Admin, API keys (a server secret works too). The guides write nothing until then and until you switch them on.';

/** What every guide shares (Admin, AI guide). */
export interface GuideSettings {
  /** The master switch: off stops every guide. */
  guideOn: boolean;
  dailyPostCap: number;
  dailyMessageCap: number;
  dailyEmailCap: number;
  memberMessageWeekCap: number;
  memberEmailWeekCap: number;
  memberEmailMonthCap: number;
  emailsOn: boolean;
  monthlySpendLimitUsd: number;
  /** A member's messages to guides, a day (all guides together). */
  chatDailyLimit: number;
  /** How long chats with guides are kept. */
  chatRetentionDays: number;
  siteUrl: string;
}

export const DEFAULT_GUIDE_SETTINGS: GuideSettings = {
  guideOn: false, dailyPostCap: 20, dailyMessageCap: 20, dailyEmailCap: 50,
  memberMessageWeekCap: 1, memberEmailWeekCap: 1, memberEmailMonthCap: 3,
  emailsOn: true, monthlySpendLimitUsd: 20, chatDailyLimit: 20, chatRetentionDays: 365,
  siteUrl: 'https://community.theindiefilmcollective.org',
};

export interface GuideOverview {
  settings: GuideSettings;
  today: { posts: number; messages: number; emails: number; chats: number };
  queued: number;
  spendThisMonth: number;
}

export type GuideSettingsPatch = Partial<GuideSettings>;

// One guide ---------------------------------------------------------------------------------------------------------------

export type GuideScope = 'community' | 'all_open' | 'spaces' | 'draft';
export const GUIDE_SCOPES: { id: GuideScope; label: string; hint: string }[] = [
  { id: 'community', label: 'The whole community', hint: 'Welcomes, introductions, milestones and emails, plus the Spaces you choose.' },
  { id: 'all_open', label: 'All open Spaces', hint: 'Every public and members-only Space, new ones too, plus private Spaces you choose.' },
  { id: 'spaces', label: 'Only the Spaces I choose', hint: 'Nowhere else.' },
  { id: 'draft', label: 'Draft', hint: 'It can’t act anywhere.' },
];

export type TonePreset = 'friendly' | 'mentor' | 'hype' | 'calm' | 'witty' | 'custom';
/** Each preset with a short sample line, written here (no AI call). */
export const TONE_PRESETS: { id: TonePreset; label: string; sample: string }[] = [
  { id: 'friendly', label: 'Friendly', sample: 'Welcome in! Glad you found us. What are you working on?' },
  { id: 'mentor', label: 'Mentor', sample: 'Good question. Start with sound: a clean recording saves a lot of fixes later.' },
  { id: 'hype', label: 'Hype', sample: 'First short finished? That’s huge. Show us!' },
  { id: 'calm', label: 'Calm', sample: 'No rush. Share it whenever you’re ready.' },
  { id: 'witty', label: 'Witty', sample: 'A film with no reshoots? Tell us your secret.' },
  { id: 'custom', label: 'Custom', sample: 'Uses only the personality you write below.' },
];

export type GuideProvider = 'anthropic' | 'openai' | 'gemini';

export interface Guide {
  id: string;
  profileId: string;
  isDefault: boolean;
  name: string;
  handle: string;
  avatar?: MockStill;
  bio: string;
  guideOn: boolean;
  scope: GuideScope;
  spaceIds: string[];
  instructions: string;
  tonePreset: TonePreset;
  personality: string;
  /** Null: the site's provider (Admin, AI guide). */
  provider: GuideProvider | null;
  model: string | null;
  welcomeOn: boolean;
  introductionsOn: boolean;
  startersOn: boolean;
  nudgesOn: boolean;
  milestonesOn: boolean;
  repliesOn: boolean;
  quietRepliesOn: boolean;
  spaceWelcomeOn: boolean;
  chatOn: boolean;
  /** Show the "AI" tag beside its name (Joey, 2026-11-14). On unless turned off. */
  aiTagOn: boolean;
  welcomeEmailOn: boolean;
  checkinEmailOn: boolean;
  nudgeAfterHours: number;
  quietAfterHours: number;
  introductionsPerWeek: number;
  startersPerWeek: number;
  checkinAfterDays: number;
  /** On, the master switch on, and not a draft. */
  live: boolean;
  today: { posts: number; messages: number; chats: number };
}

export type GuidePatch = Partial<Omit<Guide, 'id' | 'profileId' | 'isDefault' | 'handle' | 'avatar' | 'live' | 'today'>>;

export type GuideBehaviour = 'welcomeOn' | 'introductionsOn' | 'startersOn' | 'nudgesOn' | 'milestonesOn' | 'repliesOn' | 'quietRepliesOn'
  | 'spaceWelcomeOn' | 'chatOn' | 'welcomeEmailOn' | 'checkinEmailOn';
/** The behaviour switches. "community" ones only work for a whole-community guide. */
export const GUIDE_BEHAVIOURS: { key: GuideBehaviour; label: string; hint: string; community?: boolean }[] = [
  { key: 'welcomeOn', label: 'Welcome newcomers', hint: 'A short post that mentions them and suggests people and Spaces.', community: true },
  { key: 'introductionsOn', label: 'Introduce members', hint: 'By message, to members who share a role or city, when both allow it.', community: true },
  { key: 'milestonesOn', label: 'Celebrate milestones', hint: 'A first post, a film shared, a join anniversary. Lab decisions are never announced.', community: true },
  { key: 'welcomeEmailOn', label: 'Welcome email', hint: 'A day after someone verifies their email address.', community: true },
  { key: 'checkinEmailOn', label: 'Check-in email', hint: 'After a member has been away for a while.', community: true },
  { key: 'startersOn', label: 'Start conversations', hint: 'An open question a few times a week in each of its Spaces.' },
  { key: 'nudgesOn', label: 'Nudge unanswered questions', hint: 'Mentions a few members who wrote about the same topic.' },
  { key: 'quietRepliesOn', label: 'Reply to quiet posts', hint: 'A friendly word on a post nobody has answered yet.' },
  { key: 'spaceWelcomeOn', label: 'Welcome new Space members', hint: 'A short welcome when someone joins one of its Spaces.' },
  { key: 'repliesOn', label: 'Reply when mentioned', hint: 'When someone mentions it or answers one of its posts.' },
  { key: 'chatOn', label: 'Members can chat with it', hint: 'From its profile, in Messages. Within each member’s daily limit.' },
];

export const GUIDE_LIMITS = { instructions: 2000, personality: 500, bio: 300 } as const;

/** Words that make a guide out to be a person (the database refuses the same). */
export function claimsToBeHuman(words: string): boolean {
  return /(not|never|isn'?t|aren'?t)\s+(an?\s+)?(ai|bot|machine|robot|computer)\b/i.test(words)
    || /(pretend|claim|say|act|insist|tell\s+\w+)\w*\s+(to\s+be|you\s+are|you're|that\s+you\s+are|like)\s+(an?\s+)?(real\s+)?(human|person|people|man|woman)\b/i.test(words)
    || /\b(you\s+are|you're|i\s+am|i'm)\s+(an?\s+)?(real\s+)?(human|person)\b/i.test(words);
}

/** Problems with a guide's settings, matching the database's checks. */
export function guideProblems(p: GuidePatch, creating = false): string[] {
  const out: string[] = [];
  if ((creating || p.name !== undefined) && ((p.name ?? '').trim().length < 2 || (p.name ?? '').trim().length > 40)) out.push('Give the guide a name of 2 to 40 characters.');
  if (p.instructions !== undefined && p.instructions.length > GUIDE_LIMITS.instructions) out.push('Keep the instructions to 2,000 characters.');
  if (p.personality !== undefined && p.personality.length > GUIDE_LIMITS.personality) out.push('Keep the personality to 500 characters.');
  if (p.bio !== undefined && p.bio.length > GUIDE_LIMITS.bio) out.push('Keep the bio to 300 characters.');
  if (p.tonePreset === 'custom' && !(p.personality ?? '').trim()) out.push('A custom tone needs a personality.');
  if ([p.instructions, p.personality, p.bio].some((w) => w && claimsToBeHuman(w))) out.push('A guide is always an AI. Its instructions, personality and bio can’t say it’s a person.');
  if (p.model && !p.provider) out.push('Choose a provider for that model.');
  if (p.provider === 'anthropic' && p.model && !/^claude-[a-z0-9.-]{3,60}$/.test(p.model)) out.push('A Claude model name starts with claude-.');
  if (p.provider === 'openai' && p.model && !/^(gpt-|o[0-9])[a-z0-9.-]{1,60}$/.test(p.model)) out.push('An OpenAI model name starts with gpt- (or o and a digit).');
  if (p.provider === 'gemini' && p.model && !/^gemini-[a-z0-9.-]{3,60}$/.test(p.model)) out.push('A Gemini model name starts with gemini-.');
  const range = (v: number | undefined, lo: number, hi: number, what: string) => {
    if (v !== undefined && (!Number.isInteger(v) || v < lo || v > hi)) out.push(`${what} must be a whole number from ${lo} to ${hi}.`);
  };
  range(p.nudgeAfterHours, 1, 168, 'Hours before a nudge');
  range(p.quietAfterHours, 1, 336, 'Hours before replying to a quiet post');
  range(p.introductionsPerWeek, 0, 100, 'Introductions a week');
  range(p.startersPerWeek, 0, 21, 'Conversation starters a week');
  range(p.checkinAfterDays, 7, 365, 'Days away before a check-in');
  return out;
}

/** A new guide's starting point (the database's defaults). */
export const NEW_GUIDE: GuidePatch = {
  name: '', bio: '', guideOn: false, scope: 'draft', spaceIds: [], instructions: '', tonePreset: 'friendly', personality: '', provider: null, model: null,
  welcomeOn: false, introductionsOn: false, startersOn: true, nudgesOn: false, milestonesOn: false, repliesOn: true, quietRepliesOn: false,
  spaceWelcomeOn: false, chatOn: true, aiTagOn: true, welcomeEmailOn: false, checkinEmailOn: false,
  nudgeAfterHours: 24, quietAfterHours: 48, introductionsPerWeek: 5, startersPerWeek: 3, checkinAfterDays: 30,
};

// The log ----------------------------------------------------------------------------------------------------------------

export type GuideLogAction = 'post' | 'comment' | 'message' | 'email' | 'support_reply' | 'skipped' | 'refused' | 'failed' | 'note_requested' | 'chat';
export interface GuideLogEntry {
  id: string;
  at: string;
  feature: 'guide' | 'support';
  action: GuideLogAction;
  trigger: string;
  member: MemberCard | null;
  /** Which guide, for the guides' own lines. */
  guideName: string | null;
  summary: string;
}

export const LOG_ACTION_LABELS: Record<GuideLogAction, string> = {
  post: 'Posted', comment: 'Commented', message: 'Sent a message', email: 'Queued an email', support_reply: 'Support reply',
  skipped: 'Skipped', refused: 'Words refused', failed: 'Failed', note_requested: 'Note requested', chat: 'Chat reply',
};

export const TRIGGER_LABELS: Record<string, string> = {
  welcome: 'Welcome', introduction: 'Introduction', starter: 'Conversation starter', nudge: 'Unanswered question', milestone: 'Milestone',
  reply: 'Reply', welcome_email: 'Welcome email', checkin_email: 'Check-in email', note_email: 'Note from you', support_chat: 'Support chat',
  quiet: 'Quiet post', space_welcome: 'New Space member', chat: 'Chat',
};

/** Problems with the shared settings, matching the database's checks on guide_settings. */
export function guideSettingsProblems(p: GuideSettingsPatch): string[] {
  const out: string[] = [];
  const range = (v: number | undefined, lo: number, hi: number, what: string) => {
    if (v !== undefined && (!Number.isInteger(v) || v < lo || v > hi)) out.push(`${what} must be a whole number from ${lo} to ${hi}.`);
  };
  range(p.dailyPostCap, 0, 500, 'Posts a day');
  range(p.dailyMessageCap, 0, 500, 'Messages a day');
  range(p.dailyEmailCap, 0, 5000, 'Emails a day');
  range(p.memberMessageWeekCap, 0, 20, 'Messages a week per member');
  range(p.memberEmailWeekCap, 0, 7, 'Emails a week per member');
  range(p.memberEmailMonthCap, 0, 31, 'Emails a month per member');
  range(p.chatDailyLimit, 0, 200, 'Messages to guides a day per member');
  range(p.chatRetentionDays, 30, 3650, 'Days to keep chats');
  if (p.monthlySpendLimitUsd !== undefined && !(p.monthlySpendLimitUsd >= 0 && p.monthlySpendLimitUsd <= 10000)) out.push('The monthly spend limit must be from $0 to $10,000.');
  return out;
}

// Profiles and chats ------------------------------------------------------------------------------------------------------

export interface GuideProfile {
  profileId: string;
  guideId: string;
  handle: string;
  displayName: string;
  avatar?: MockStill;
  bio: string;
  /** Unset on older rows: on. */
  aiTagOn?: boolean;
  live: boolean;
  chatOpen: boolean;
  spaces: { id: string; name: string; slug: string }[];
  recentPosts: { id: string; body: string; createdAt: string; space: { name: string; slug: string } }[];
}

export type GuideChatStatus = 'sent' | 'off' | 'limit' | 'spend_limit';
export interface GuideChatResult { status: GuideChatStatus; conversationId?: string; replyNote?: string }

export const GUIDE_CHAT_NOTES: Record<Exclude<GuideChatStatus, 'sent'>, string> = {
  off: 'This guide isn’t taking chats right now.',
  limit: 'You’ve reached today’s limit for messages to guides. Try again tomorrow.',
  spend_limit: 'The guides have reached this month’s limit, so they can’t answer right now.',
};
export const GUIDE_CHAT_PERSON = 'You can still reach a person through Help.';
