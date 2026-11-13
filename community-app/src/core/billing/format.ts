import { TIERS } from '../membership/tiers';
import type { BillingSummary, DiscountCode, TierId } from './types';

export function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function tierName(id: TierId | string): string {
  return TIERS.find((t) => t.id === id)?.name ?? String(id);
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export function trialWords(days: number): string {
  return days > 0 ? `${days}-day free trial` : 'No trial';
}

export function discountWords(code: Pick<DiscountCode, 'percentOff' | 'amountOffCents'>): string {
  return code.percentOff != null ? `${code.percentOff}% off` : `${money(code.amountOffCents ?? 0)} off`;
}

/** One sentence on where the member stands, for the Membership card. */
export function standing(summary: BillingSummary): string {
  const s = summary.subscription;
  if (summary.source === 'hand') {
    const until = summary.handTier?.endsAt ? ` until ${shortDate(summary.handTier.endsAt)}` : '';
    return `Set by the Super Admin${until}.`;
  }
  if (s && summary.source === 'stripe') {
    if (s.status === 'canceled' || s.cancelAtPeriodEnd) return `Cancelled. You keep ${tierName(s.tier)} until ${shortDate(s.status === 'trialing' ? s.trialEnd : s.currentPeriodEnd)}, then move to the free tier.`;
    if (s.status === 'trialing') return `Free trial until ${shortDate(s.trialEnd)}. Then ${tierName(s.tier)} is charged monthly.`;
    if (s.status === 'past_due') return `Your last payment didn’t go through. You keep ${tierName(s.tier)} until ${shortDate(s.graceUntil)}; update your card in Manage billing.`;
    return s.currentPeriodEnd ? `Renews ${shortDate(s.currentPeriodEnd)}.` : 'Paid monthly.';
  }
  return 'Free forever. Upgrade any time.';
}
