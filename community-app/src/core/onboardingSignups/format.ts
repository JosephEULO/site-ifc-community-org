/** admin_card_v2: times in the viewer's own time zone with its abbreviation, and short link labels. */
import { fmtDate } from '../i18n';

export const dateText = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
export const shortDate = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short' });
export const timeWithZone = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
/** The viewer's zone abbreviation now ("EST"), for "Times shown in EST". */
export function zoneName(at: Date = new Date()): string {
  const part = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(at).find((p) => p.type === 'timeZoneName');
  return part?.value ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}
/** A clicked link as a short label: host and path, never a query. */
export function linkLabel(link: string | null): string | null {
  if (!link) return null;
  try { const u = new URL(link); return u.pathname.length > 1 ? `${u.host}${u.pathname}` : u.host; } catch { return link; }
}
