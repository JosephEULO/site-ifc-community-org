/**
 * The month calendar on the Studio Events page: days with events are marked, today is ringed, and choosing a day
 * filters the list to it (choose it again to clear).
 */
import clsx from 'clsx';
import { useState } from 'react';
import type { CommunityEvent } from '@/core/types';
import { Icon } from '@/design-system';
import { StudioCard } from '../kit';
import { dayKey } from './eventFilters';
import { fmtDate, fmtNumber, useT } from '@/core/i18n';

/** Sunday to Saturday (Jan 4, 2026 was a Sunday), named in the language on screen. Arabic, Persian and Thai
 *  have no short names, only whole words that run into each other in a narrow column, so they show the one-letter ones. */
const weekdays = () => {
  const days = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + i));
  const short = days.map((d) => fmtDate(d, { weekday: 'short' }));
  const width = short.some((w) => w.length > 5) ? 'narrow' : 'short';
  return days.map((d) => [fmtDate(d, { weekday: width }).toUpperCase(), fmtDate(d, { weekday: 'long' })] as const);
};

export function MonthCalendar({ events, selected, onSelect, id }: {
  events: CommunityEvent[]; selected: string | null; onSelect: (day: string | null) => void; id?: string;
}) {
  const today = new Date();
  const { t } = useT('studioEvents');
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const counts = new Map<string, number>();
  for (const e of events) counts.set(dayKey(e.startsAt), (counts.get(dayKey(e.startsAt)) ?? 0) + 1);

  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const title = fmtDate(month, { month: 'long', year: 'numeric' });
  const step = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const todayKey = dayKey(today);

  return (
    <StudioCard id={id} aria-label={t('Calendar.label')} className="p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => step(-1)} aria-label={t('Calendar.prev')} className="grid size-8 place-items-center rounded-md hover:bg-surface-2 hover:text-tungsten">
          <Icon name="chevron" className="size-5 rotate-90 rtl:-rotate-90" />
        </button>
        <h2 aria-live="polite" className="text-base font-medium">{title}</h2>
        <button type="button" onClick={() => step(1)} aria-label={t('Calendar.next')} className="grid size-8 place-items-center rounded-md hover:bg-surface-2 hover:text-tungsten">
          <Icon name="chevron" className="size-5 -rotate-90 rtl:rotate-90" />
        </button>
      </div>
      <table className="mt-3 w-full table-fixed border-collapse text-center text-sm">
        <thead>
          <tr>{weekdays().map(([short, long]) => <th key={long} scope="col" abbr={long} className="pb-2 text-[11px] font-semibold tracking-wide text-text/85">{short}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((d, i) => {
                if (d === null) return <td key={i} />;
                const date = new Date(month.getFullYear(), month.getMonth(), d);
                const key = dayKey(date);
                const n = counts.get(key) ?? 0;
                const isSelected = selected === key;
                const label = `${fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${n ? t('Calendar.events', { count: n }) : t('Calendar.noEvents')}${key === todayKey ? t('Calendar.today') : ''}`;
                return (
                  <td key={i} className="py-0.5">
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={isSelected}
                      data-has-events={n > 0 || undefined}
                      data-today={key === todayKey || undefined}
                      onClick={() => onSelect(isSelected ? null : key)}
                      className={clsx(
                        'relative mx-auto grid size-9 place-items-center rounded-full transition',
                        isSelected ? 'bg-tungsten font-semibold text-ink' : n ? 'font-semibold text-tungsten hover:bg-surface-2' : 'text-text hover:bg-surface-2',
                        key === todayKey && !isSelected && 'ring-2 ring-tungsten',
                      )}
                    >
                      {fmtNumber(d)}
                      {n > 0 && !isSelected && <span aria-hidden className="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-tungsten" />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </StudioCard>
  );
}
