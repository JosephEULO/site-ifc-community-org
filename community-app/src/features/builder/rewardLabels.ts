/**
 * Names for reward levels (the earlier levels, and the rewards engine's steps, bonus steps and every-phase month) and
 * for what an approved month started, shared by the member's scorecard and Admin, Beta Builders.
 */
import { fmtDate } from '@/core/i18n';
import type { RewardGrant, RewardLevel } from '@/core/builder';

type T = (k: string, o?: Record<string, unknown>) => string;

export function levelLabel(t: T, level: RewardLevel | string): string {
  const step = /^step_(\d+)$/.exec(level);
  if (step) return t('Steps.stepName', { n: Number(step[1]) });
  const bonus = /^bonus_(\d+)$/.exec(level);
  if (bonus) return t('Steps.bonusName', { n: Number(bonus[1]) });
  if (level === 'every_phase') return t('Steps.everyPhaseName');
  if (level === 'tester_of_phase') return t('Steps.testerOfPhaseName');
  return t(`levels.${level}`);
}

/** One line for what an approved month started: a Collective+ extra or the Emerging grant, with its dates, or covered. */
export function grantLabel(t: T, g: RewardGrant): string {
  const tier = t(`Steps.tiers.${g.tier}`);
  if (g.kind === 'covered' || !g.startsAt || !g.endsAt) return t('Steps.grantCovered', { tier });
  return t('Steps.grantDates', { tier, from: fmtDate(g.startsAt), to: fmtDate(g.endsAt) });
}
