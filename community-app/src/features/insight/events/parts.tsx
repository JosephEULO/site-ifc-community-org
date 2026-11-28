/** Shared pieces of Rough Cuts Events: the status line, the feedback a film asks for, and date helpers for the forms. */
import { Pill } from '@/design-system';
import { fmtDate, fmtDateTime, useT } from '@/core/i18n';
import type { EntryFeedback, EntryStatus, RoughCutEvent } from '@/core/roughCutEvents';
import { categoryName } from '../labels';

/** "2026-12-12T19:00" for a datetime-local box, in the member's own time zone. */
export function localDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** "2026-12-12" for a date box, in the member's own time zone, `plusDays` later. */
export function localDay(iso: string | null, plusDays = 0): string {
  if (!iso) return '';
  return localDateTime(new Date(new Date(iso).getTime() + plusDays * 86_400_000).toISOString()).slice(0, 10);
}
/** A datetime-local or date box's value as ISO, or null when empty. A date alone means the end of that day. */
export function boxToIso(value: string, endOfDay = false): string | null {
  if (!value) return null;
  const d = new Date(value.length === 10 ? `${value}T${endOfDay ? '23:59:00' : '00:00:00'}` : value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function EventStatusPill({ event: e }: { event: RoughCutEvent }) {
  const { t } = useT('insight');
  if (e.status === 'draft') return <Pill>{t('RoughCutEvents.draft')}</Pill>;
  if (e.status === 'archived') return <Pill>{t('RoughCutEvents.archived')}</Pill>;
  if (e.accepting) {
    return <Pill tone="tungsten">{e.submissionsCloseAt ? t('RoughCutEvents.openUntil', { date: fmtDate(e.submissionsCloseAt, { month: 'short', day: 'numeric' }) }) : t('RoughCutEvents.open')}</Pill>;
  }
  return <Pill>{t('RoughCutEvents.closed')}</Pill>;
}

export function EntryStatusPill({ status }: { status: EntryStatus }) {
  const { t } = useT('insight');
  return <Pill tone={status === 'approved' ? 'tungsten' : 'neutral'}>{t(`RoughCutEvents.entry.${status}`)}</Pill>;
}

export function whenText(iso: string) {
  return fmtDateTime(iso, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** What the filmmaker asks viewers about: their categories (rated ones marked) and their questions. */
export function FeedbackAsked({ feedback, withQuestions = false }: { feedback: EntryFeedback; withQuestions?: boolean }) {
  const { t } = useT('insight');
  if (!feedback.categories.length && !feedback.questions.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-1.5" aria-label={t('RoughCutEvents.asksAbout')}>
        {feedback.categories.map((c) => <li key={c.key}><Pill>{categoryName(c)}{c.rating ? ` · ${t('RoughCutEvents.rated')}` : ''}</Pill></li>)}
      </ul>
      {withQuestions && feedback.questions.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-muted">{feedback.questions.map((q, i) => <li key={q.id ?? i}>“{q.text}”</li>)}</ul>
      )}
    </div>
  );
}
