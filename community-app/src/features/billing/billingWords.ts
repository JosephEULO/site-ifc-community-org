/**
 * Billing words and amounts in the language on screen (Languages module). The same sentences as core/billing's
 * standing() and trialWords(), worded from billing.json, so the Membership card follows the member's language.
 */
import { planOf, tierName, type BillingSummary } from '@/core/billing';
import { fmtDate, fmtMoney, t } from '@/core/i18n';

/** Cents as money: "$9.99" in English, "9,99 $US" in French. */
export const cents = (amount: number) => fmtMoney(amount / 100, 'USD');

/** "November 16, 2026" in the language on screen. */
export const longDate = (iso: string | null | undefined) => (iso ? fmtDate(iso, { month: 'long', day: 'numeric', year: 'numeric' }) : '');

/** "14-day free trial", or "No trial". */
export const trialLabel = (days: number) => (days > 0 ? t('billing:Words.trial', { count: days }) : t('billing:Words.noTrial'));

/** One sentence on where the member stands, for the Membership card. */
export function standingWords(summary: BillingSummary): string {
  const s = summary.subscription;
  if (summary.source === 'hand') {
    return summary.handTier?.endsAt ? t('billing:Words.handUntil', { date: longDate(summary.handTier.endsAt) }) : t('billing:Words.hand');
  }
  if (s && summary.source === 'stripe') {
    if (s.status === 'canceled' || s.cancelAtPeriodEnd) return t('billing:Words.cancelled', { tier: tierName(planOf(s)), date: longDate(s.status === 'trialing' ? s.trialEnd : s.currentPeriodEnd) });
    if (s.status === 'trialing') return t('billing:Words.trialing', { tier: tierName(planOf(s)), date: longDate(s.trialEnd) });
    if (s.status === 'past_due') return t('billing:Words.pastDue', { tier: tierName(planOf(s)), date: longDate(s.graceUntil) });
    return s.currentPeriodEnd ? t('billing:Words.renews', { date: longDate(s.currentPeriodEnd) }) : t('billing:Words.monthly');
  }
  return t('billing:Words.free');
}
