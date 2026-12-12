/**
 * Email senders gauge (Admin, Super Admin only, read-only). On Cloudflare it reads GET /admin/email-usage on the data
 * service (cloudflare/data/src/modules/senders.js emailUsage): emails sent today and this month by each sender against
 * its plan limit, fallback sends and what couldn't be sent. Counts only, never an address. The preview shows demo
 * numbers; Supabase has no such tally, so it shows nothing.
 */
import { BACKEND } from '../api/backend';
import { call } from '../api/cloudflareClient';
import { buildViewer } from '../api/mockApi';
import { isSuperAdmin } from '../permissions';
import type { Viewer } from '../types';

export interface UsageCount { sent: number; limit: number | null }
export interface SenderUsage {
  id: 'brevo' | 'resend' | 'cloudflare';
  label: string;
  role: 'primary' | 'fallback';
  /** For fallbacks: whether EMAIL_FALLBACK lists it. */
  inChain?: boolean;
  /** Its key (or, for Cloudflare, its binding) is set on the data service. */
  connected: boolean;
  day: UsageCount;
  month: UsageCount;
  exact: boolean;
  note: string;
}
export interface EmailUsage {
  day: string;
  month: string;
  countingSince: string | null;
  /** EMAIL_PRIMARY: who sends transactional email first. */
  primary: SenderUsage['id'];
  providers: SenderUsage[];
  fallbackSends: { day: number; month: number };
  notSent: { failed: number; waiting: number; notConfigured: number };
  exactness: string[];
}

/** The gauge's colour: green under 70%, amber from 70% to 90%, red over 90%. */
export type UsageLevel = 'ok' | 'warn' | 'high';
export function usageLevel(sent: number, limit: number | null): UsageLevel | null {
  if (!limit || limit <= 0) return null;
  const pct = (sent / limit) * 100;
  return pct > 90 ? 'high' : pct >= 70 ? 'warn' : 'ok';
}
export const usagePercent = (sent: number, limit: number | null): number | null =>
  limit && limit > 0 ? Math.min(100, Math.round((sent / limit) * 100)) : null;

const DEMO: EmailUsage = {
  day: '2026-12-12', month: '2026-12', countingSince: '2026-12-01', primary: 'brevo',
  providers: [
    { id: 'brevo', label: 'Brevo', role: 'primary', inChain: true, connected: true, day: { sent: 231, limit: 300 }, month: { sent: 2840, limit: null }, exact: true,
      note: 'Includes the newsletter and its confirm emails (always Brevo), from the newsletter’s own tally; sign-in codes, notices and invites from the send tally.' },
    { id: 'cloudflare', label: 'Cloudflare Email', role: 'fallback', inChain: true, connected: true, day: { sent: 12, limit: null }, month: { sent: 140, limit: 3000 }, exact: false,
      note: 'Workers Paid includes 3,000 a month, then $0.35 per 1,000. Cloudflare raises a new sender’s daily quota over time, so the daily limit is shown only when EMAIL_LIMIT_CLOUDFLARE_DAY is set. Its month follows the Cloudflare billing cycle.' },
    { id: 'resend', label: 'Resend', role: 'fallback', inChain: false, connected: false, day: { sent: 0, limit: 100 }, month: { sent: 0, limit: 3000 }, exact: false,
      note: 'Counted by New York day and calendar month; Resend’s day resets at midnight UTC and its month may follow the billing cycle.' },
  ],
  fallbackSends: { day: 12, month: 140 },
  notSent: { failed: 1, waiting: 0, notConfigured: 0 },
  exactness: ['Preview: demo numbers.'],
};

export async function emailUsage(claimed: Viewer): Promise<EmailUsage | null> {
  if (BACKEND === 'cloudflare') {
    const r = await call<EmailUsage>('/admin/email-usage');
    return r.ok ? r.value : null;
  }
  if (BACKEND === 'supabase') return null;
  return isSuperAdmin(buildViewer(claimed.member?.id ?? null)) ? DEMO : null;
}
