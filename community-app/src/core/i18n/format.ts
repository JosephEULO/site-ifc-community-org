/**
 * Dates, times and numbers in the language on screen (Languages module). Screens use these instead of
 * toLocaleString(undefined, ...) so a member reading in French sees "16 nov." and "1 234", not "Nov 16" and "1,234".
 */
import { currentLanguage, currentLocale } from './i18n';

type DateInput = string | number | Date;

const asDate = (d: DateInput) => (d instanceof Date ? d : new Date(d));

export function fmtDate(d: DateInput, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  return asDate(d).toLocaleDateString(currentLocale(), opts);
}

export function fmtTime(d: DateInput, opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }): string {
  return asDate(d).toLocaleTimeString(currentLocale(), opts);
}

export function fmtDateTime(d: DateInput, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }): string {
  return asDate(d).toLocaleString(currentLocale(), opts);
}

export function fmtNumber(n: number, opts?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(currentLocale(), opts);
}

export function fmtMoney(amount: number, currency = 'USD', opts?: Intl.NumberFormatOptions): string {
  return amount.toLocaleString(currentLocale(), { style: 'currency', currency, ...opts });
}

/** "Maya, Sam and Lena" in the language on screen. */
export function fmtList(items: readonly string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  try {
    return new Intl.ListFormat(currentLocale(), { style: 'long', type }).format(items);
  } catch {
    return items.join(', ');
  }
}

/** "5m ago" in English (as before); the language's own short form elsewhere ("hace 5 min", "il y a 5 min"). */
export function fmtAgo(iso: DateInput, now = Date.now()): string {
  const minutes = Math.max(1, Math.round((now - asDate(iso).getTime()) / 60000));
  const hours = Math.round(minutes / 60);
  const days = Math.round(hours / 24);
  const [value, unit] = minutes < 60 ? [minutes, 'minute' as const] : hours < 24 ? [hours, 'hour' as const] : [days, 'day' as const];
  if (currentLanguage() === 'en') return `${value}${unit === 'minute' ? 'm' : unit === 'hour' ? 'h' : 'd'} ago`;
  // "short", not "narrow": French narrow reads "-2 h"; short reads "il y a 2 h" (es "hace 2 h", pt "há 2 h").
  return new Intl.RelativeTimeFormat(currentLocale(), { numeric: 'always', style: 'short' }).format(-value, unit);
}
