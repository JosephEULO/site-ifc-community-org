import { fmtDate, t } from '@/core/i18n';
import { TIERS } from '@/core/membership/tiers';
import { editedLevelName, isLevelWordId } from '@/core/membership/levelWords';
import type { AccessRule } from '@/core/membership/moduleAccess';

/** "November 16, 2026" in the language on screen (replaces billing's English-only shortDate in the admin screens). */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return fmtDate(iso, { month: 'long', day: 'numeric', year: 'numeric' });
}


/** A tier's name in the language on screen (the names come from core/membership in English). */
export function tierLabel(id: string): string {
  const edited = isLevelWordId(id) ? editedLevelName(id) : null;
  if (edited) return edited;
  const name = TIERS.find((x) => x.id === id)?.name ?? id;
  return t(`admin:tiers.${id}`, { defaultValue: name });
}

/** describeRule, in the language on screen: "Everyone", "Filmmaker and up", "Admins only" or the tiers picked. */
export function ruleWords(rule: AccessRule): string {
  if (rule.kind === 'min') return rule.tier === 'community' ? t('admin:AccessControl.everyone') : t('admin:tierAndUp', { tier: tierLabel(rule.tier) });
  if (!rule.tiers.length) return t('admin:AccessControl.adminsOnly');
  return rule.tiers.map(tierLabel).join(', ');
}
