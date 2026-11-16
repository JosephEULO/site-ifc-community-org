import { fmtAgo, fmtNumber } from './i18n/format';
import { currentLanguage, currentLocale } from './i18n/i18n';

/** "5m ago" (English) or the language's own short form; see core/i18n/format. */
export function timeAgo(iso: string, now = Date.now()): string {
  return fmtAgo(iso, now);
}

export function eventDate(iso: string): { day: string; month: string; full: string } {
  const d = new Date(iso);
  const locale = currentLocale();
  return {
    day: d.toLocaleDateString(locale, { day: 'numeric' }),
    month: d.toLocaleDateString(locale, { month: 'short' }),
    full: d.toLocaleString(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  };
}

/** 1.2k in English; the language's own compact form elsewhere ("1,2 k", "1,2 mil"). */
export function formatCount(n: number): string {
  if (currentLanguage() === 'en') return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
  return n >= 1000 ? fmtNumber(n, { notation: 'compact', maximumFractionDigits: n >= 10000 ? 0 : 1 }) : fmtNumber(n);
}
