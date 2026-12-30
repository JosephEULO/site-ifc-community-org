import { fmtDate, fmtMoney, t } from '@/core/i18n';
import { TALENT_CREATOR_PLAN, TIERS, talentCreatorName } from '../membership/tiers';
import type { BillingSummary, DiscountCode, TierId } from './types';

/** "$9.99" in English; the language's own form elsewhere ("9,99 US$"). */
export function money(cents: number): string {
  return fmtMoney(cents / 100);
}

/** A level's or a path's name: Collective+ Talent & Creator for the talent_creator plan. */
export function tierName(id: TierId | string): string {
  if (id === TALENT_CREATOR_PLAN) return talentCreatorName();
  return TIERS.find((t) => t.id === id)?.name ?? String(id);
}

/** The path a subscription pays for (older rows have no plan: it is their tier). */
export const planOf = (s: { tier: string; plan?: string | null }) => s.plan ?? s.tier;

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return fmtDate(iso, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function trialWords(days: number): string {
  return days > 0 ? t('core:Billing.trial', { count: days }) : t('core:Billing.noTrial');
}

export function discountWords(code: Pick<DiscountCode, 'percentOff' | 'amountOffCents'>): string {
  return code.percentOff != null ? t('core:Billing.percentOff', { n: code.percentOff }) : t('core:Billing.amountOff', { amount: money(code.amountOffCents ?? 0) });
}

/** One sentence on where the member stands, for the Membership card. */
export function standing(summary: BillingSummary): string {
  const s = summary.subscription;
  if (summary.source === 'hand') {
    return summary.handTier?.endsAt ? t('core:Billing.standing.handUntil', { date: shortDate(summary.handTier.endsAt) }) : t('core:Billing.standing.hand');
  }
  if (s && summary.source === 'stripe') {
    if (s.status === 'canceled' || s.cancelAtPeriodEnd) return t('core:Billing.standing.cancelled', { tier: tierName(planOf(s)), date: shortDate(s.status === 'trialing' ? s.trialEnd : s.currentPeriodEnd) });
    if (s.status === 'trialing') return t('core:Billing.standing.trialing', { tier: tierName(planOf(s)), date: shortDate(s.trialEnd) });
    if (s.status === 'past_due') return t('core:Billing.standing.pastDue', { tier: tierName(planOf(s)), date: shortDate(s.graceUntil) });
    return s.currentPeriodEnd ? t('core:Billing.standing.renews', { date: shortDate(s.currentPeriodEnd) }) : t('core:Billing.standing.paidMonthly');
  }
  return t('core:Billing.standing.free');
}
