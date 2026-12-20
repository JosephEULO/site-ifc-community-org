/**
 * email_insights (EMAILSEND-003, off to start; also needs email_tracking): the rules for the tracking strip on each email
 * tile, the details' Delivered · Opened · Clicked lines and the "View sent copy" link. Off, nothing here shows.
 */
import { adminStore } from '../api/adminStore';
import type { SeriesEmail, SeriesEmailEvents } from './types';

export const insightsOn = (): boolean => adminStore.isModuleOn('email_insights') && adminStore.isModuleOn('email_tracking');

/** The emails this service keeps a copy of when it sends them (the invite, email 1). Email 0 is the website's own. */
export const COPY_KEPT: ReadonlySet<SeriesEmail> = new Set(['1']);

/** The sent-copy page for a card's email (opens in a new tab). */
export const sentCopyPath = (signupId: string, email: SeriesEmail) =>
  `/admin/email-sent?signup=${encodeURIComponent(signupId)}&email=${encodeURIComponent(email)}`;

export interface TrackingSummary {
  /** First delivery. */ delivered: string | null;
  /** Latest open, and how many were counted. */ opened: string | null; opens: number;
  /** Latest click, and how many. */ clicked: string | null; clicks: number;
  bounced: { kind: string; at: string } | null;
  complained: string | null;
}

/** What Brevo reported for one email, as the strip and the details show it (times are ISO, events newest first). */
export function trackingSummary(ev: SeriesEmailEvents | undefined): TrackingSummary {
  return {
    delivered: ev?.delivered.length ? ev.delivered[ev.delivered.length - 1] ?? null : null,
    opened: ev?.opened[0] ?? null, opens: ev?.opened.length ?? 0,
    clicked: ev?.clicks[0]?.at ?? null, clicks: ev?.clicks.length ?? 0,
    bounced: ev?.bounce ?? null,
    complained: ev?.complained ?? null,
  };
}
