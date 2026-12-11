import { t } from '@/core/i18n';

/** "in 3 days", "in 5 hours", "in 20 minutes" for things that close later, in the language on screen. */
export function timeUntil(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return t('community:time.now');
  const min = Math.round(ms / 60_000);
  if (min < 60) return t('community:time.minutes', { count: min });
  const h = Math.round(min / 60);
  if (h < 48) return t('community:time.hours', { count: h });
  const d = Math.round(h / 24);
  return t('community:time.days', { count: d });
}
