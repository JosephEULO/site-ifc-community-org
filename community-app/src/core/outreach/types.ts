/**
 * Outreach modules (Services builder, Joey 2026-11-16): the community newsletter (Brevo), phone and browser
 * notifications (OneSignal) and the outside services' settings (the UptimeRobot status page, the newsletter's daily
 * limit). The same rules as supabase/migrations/20261117500000_newsletter_module.sql and 20261117510000_push_notifications.sql.
 */
import { t } from '@/core/i18n';
export type NewsletterIssueStatus = 'draft' | 'sending' | 'sent' | 'cancelled';

export interface NewsletterIssue {
  id: string;
  subject: string;
  /** Only drafts carry their text (the rest can't be edited). */
  body: string | null;
  status: NewsletterIssueStatus;
  /** A test copy reached the Super Admin; needed before Send (Code Checker M4). */
  testSent: boolean;
  testWaiting: boolean;
  recipients: number;
  sent: number;
  failed: number;
  waiting: number;
  createdAt: string;
  updatedAt: string;
  queuedAt: string | null;
  finishedAt: string | null;
}

export interface NewsletterStatus {
  moduleOn: boolean;
  keysSaved: boolean;
  /** Everyone it would go to now: members plus confirmed visitors. */
  subscribers: number;
  /** Visitors' sign-up (file 56): open while the Newsletter and its sign-up switch are on. */
  signupOn: boolean;
  memberSubscribers: number;
  visitorSubscribers: number;
  /** Visitors who signed up and haven't confirmed yet. */
  visitorsWaiting: number;
  dailyCap: number;
  /** Visitors' confirm emails today, and their own daily limit (file 56). */
  confirmsToday: number;
  confirmCap: number;
  sentToday: number;
  waiting: number;
  issues: NewsletterIssue[];
}

/** askFirst (newsletter_ask_first): it goes only to members who switched it on themselves; missing while that is off. */
export interface MyNewsletter { optIn: boolean; available: boolean; askFirst?: boolean }

/** A post or event picked for an issue (file 57), as the email shows it. Same shape as the server's NewsletterCard. */
export interface NewsletterCard {
  kind: 'post' | 'event';
  id: string;
  title: string;
  summary?: string | null;
  by?: string | null;
  where?: string | null;
  date: string;
  image?: string | null;
  colour?: string | null;
  link: string;
}
export interface NewsletterCardChoices { posts: NewsletterCard[]; events: NewsletterCard[] }
export const MAX_NEWSLETTER_CARDS = 6;

/** A visitor's address, as Admin, Newsletter lists it. */
export interface NewsletterVisitor { id: string; email: string; consentedAt: string; confirmedAt: string | null }
/**
 * NEWS-002: one person on the newsletter list in Admin › Newsletter & push (switch newsletter_subscribers_view): the
 * website's list read live, plus the community's own visitors. origin: full_signup when they also filled in the join card
 * (cardId: the community's card, when there is one), else newsletter_only.
 */
export type SubscriberSource = 'website' | 'community';
export type SubscriberOrigin = 'full_signup' | 'newsletter_only';
export interface NewsletterSubscriber {
  key: string; source: SubscriberSource; id: string; email: string; joinedAt: string | null; status: string;
  unsubscribedAt: string | null; origin: SubscriberOrigin; cardId: string | null; sources: SubscriberSource[];
}
export interface SubscriberTotals { total: number; fullSignup: number; newsletterOnly: number; last7Days: number; unsubscribed: number }
export interface NewsletterSubscriberPage {
  rows: NewsletterSubscriber[]; totals: SubscriberTotals; page: number; pages: number; pageSize: number; matched: number;
  /** false when the website's list couldn't be read from here (no FRONT_DB): only the community's own list is shown. */
  websiteRead: boolean;
}
export const SUBSCRIBERS_PAGE_SIZE = 50;
/** What the sign-up box needs to know (anyone may ask). */
export interface NewsletterSignupConfig { available: boolean; humanCheck: boolean }
export const SIGNUP_DONE = 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.';
export const looksLikeEmail = (v: string) => v.trim().length >= 6 && v.trim().length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v.trim());

export interface ServiceSettings { uptimeStatusUrl: string | null; newsletterDailyCap: number; /** Confirm emails a day for visitors' sign-ups (file 56), apart from the newsletter's limit. */ newsletterConfirmCap: number; brevoKeysSaved: boolean; oneSignalKeysSaved: boolean }

/** calls: whether they want "X is calling you" (MSG-008); missing while the messenger_call_push switch is off. */
export interface PushConfig { available: boolean; appId: string | null; optIn: boolean; calls?: boolean }

export interface PushAdminStatus { moduleOn: boolean; keysSaved: boolean; membersOptedIn: number; sentToday: number; failedToday: number; waiting: number }

export const SUBJECT_MAX = 150;
export const BODY_MAX = 20000;

export function draftProblems(subject: string, body: string): string[] {
  const s = subject.trim(); const b = body.trim(); const out: string[] = [];
  if (!s) out.push(t('core:Outreach.subject'));
  else if (s.length > SUBJECT_MAX || /[\r\n]/.test(s)) out.push(t('core:Outreach.subjectLong'));
  if (!b) out.push(t('core:Outreach.body'));
  else if (b.length > BODY_MAX) out.push(t('core:Outreach.bodyLong'));
  return out;
}

export const STATUS_PAGE_PATTERN = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[A-Za-z0-9._~%/-]*)?$/;

/** Days a send takes at the daily limit, for the "about N days" line. */
export const daysToSend = (recipients: number, cap: number) => Math.max(1, Math.ceil(recipients / Math.max(1, cap)));
