/**
 * Outreach modules (Services builder, Joey 2026-11-16): the community newsletter (Brevo), phone and browser
 * notifications (OneSignal) and the outside services' settings (the UptimeRobot status page, the newsletter's daily
 * limit). The same rules as supabase/migrations/20261117500000_newsletter_module.sql and 20261117510000_push_notifications.sql.
 */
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
  subscribers: number;
  dailyCap: number;
  sentToday: number;
  waiting: number;
  issues: NewsletterIssue[];
}

export interface MyNewsletter { optIn: boolean; available: boolean }

export interface ServiceSettings { uptimeStatusUrl: string | null; newsletterDailyCap: number; brevoKeysSaved: boolean; oneSignalKeysSaved: boolean }

export interface PushConfig { available: boolean; appId: string | null; optIn: boolean }

export interface PushAdminStatus { moduleOn: boolean; keysSaved: boolean; membersOptedIn: number; sentToday: number; failedToday: number; waiting: number }

export const SUBJECT_MAX = 150;
export const BODY_MAX = 20000;

export function draftProblems(subject: string, body: string): string[] {
  const s = subject.trim(); const b = body.trim(); const out: string[] = [];
  if (!s) out.push('Give the newsletter a subject.');
  else if (s.length > SUBJECT_MAX || /[\r\n]/.test(s)) out.push('Keep the subject to one line of up to 150 characters.');
  if (!b) out.push('Write the newsletter before saving it.');
  else if (b.length > BODY_MAX) out.push('Keep the newsletter under 20,000 characters.');
  return out;
}

export const STATUS_PAGE_PATTERN = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[A-Za-z0-9._~%/-]*)?$/;

/** Days a send takes at the daily limit, for the "about N days" line. */
export const daysToSend = (recipients: number, cap: number) => Math.max(1, Math.ceil(recipients / Math.max(1, cap)));
