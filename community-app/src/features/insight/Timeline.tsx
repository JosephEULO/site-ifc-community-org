/**
 * The film's timeline with a dot for each note (Rough Cuts Insight). Notes close together share one dot that shows
 * how many it holds; the dot takes its category's colour and also says, in words, the time, the categories and how
 * the notes landed, so colour is never the only signal. Clicking a dot jumps the player there and shows its notes.
 */
import clsx from 'clsx';
import { formatTimecode, type InsightCategory, type InsightNote } from '@/core/collab';
import { t as tr, useT } from '@/core/i18n';
import { categoryName, sentimentLabel } from './labels';

/** One colour per category, in the filmmaker's order; readable on the dark and light themes. */
const COLOURS = ['#e0a44a', '#6fb7e8', '#e57f7f', '#8fcf7f', '#b79be8', '#e8c76f', '#6fd6c4', '#e89bc8', '#a3a3ff', '#d9a07a', '#9ad1e8', '#c9e86f', '#e8a36f'];
export const categoryColour = (categories: InsightCategory[], key: string) => COLOURS[Math.max(0, categories.findIndex((c) => c.key === key)) % COLOURS.length]!;
export const categoryLabel = (categories: InsightCategory[], key: string) => {
  const c = categories.find((x) => x.key === key);
  return c ? categoryName(c) : tr('insight:Timeline.oldCategory');
};

export interface Cluster { start: number; end: number; notes: InsightNote[] }

/** Timecoded notes grouped when they sit within `gap` seconds of each other (about 1.5% of the film by default). */
export function clusterNotes(notes: InsightNote[], runtime: number, gap = Math.max(3, Math.round(runtime * 0.015))): Cluster[] {
  const timed = notes.filter((n) => n.atSeconds !== null).sort((a, b) => a.atSeconds! - b.atSeconds!);
  const out: Cluster[] = [];
  for (const n of timed) {
    const last = out[out.length - 1];
    if (last && n.atSeconds! - last.end <= gap) { last.notes.push(n); last.end = n.atSeconds!; }
    else out.push({ start: n.atSeconds!, end: n.atSeconds!, notes: [n] });
  }
  return out;
}

export function describeCluster(c: Cluster, categories: InsightCategory[]): string {
  const when = c.start === c.end ? formatTimecode(c.start) : tr('insight:range', { from: formatTimecode(c.start), to: formatTimecode(c.end) });
  const cats = [...new Set(c.notes.map((n) => categoryLabel(categories, n.categoryKey)))].join(', ');
  const feel = [...new Set(c.notes.map((n) => sentimentLabel(n.sentiment).toLowerCase()))].join(tr('insight:Timeline.and'));
  return tr('insight:Timeline.cluster', { when, notes: tr('insight:Count.notes', { count: c.notes.length }), categories: cats, feel });
}

export function Timeline({ notes, runtime, categories, selected, onSelect, now }: {
  notes: InsightNote[]; runtime: number; categories: InsightCategory[];
  selected: Cluster | null; onSelect: (c: Cluster) => void;
  /** Where the player is, when it reports it. */
  now: number | null;
}) {
  const { t } = useT('insight');
  const clusters = clusterNotes(notes, runtime);
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / runtime) * 100))}%`;
  // A film's timeline runs left to right in every language, like the player's own bar.
  return (
    <div dir="ltr" className="px-1 pt-3">
      <div className="relative h-8" role="group" aria-label={t('Timeline.label', { length: formatTimecode(runtime) })}>
        <div aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-line" />
        {now !== null && <div aria-hidden className="absolute top-1 h-6 w-0.5 bg-text/70" style={{ left: pct(now) }} />}
        {clusters.map((c) => {
          const colour = categoryColour(categories, c.notes[0]!.categoryKey);
          const many = c.notes.length > 1;
          const isSel = selected?.start === c.start && selected.end === c.end;
          return (
            <button
              key={`${c.start}-${c.end}`}
              type="button"
              onClick={() => onSelect(c)}
              aria-label={describeCluster(c, categories)}
              aria-pressed={isSel}
              title={describeCluster(c, categories)}
              className={clsx('absolute top-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[10px] font-bold text-ink transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten',
                many ? 'size-6' : 'size-4', isSel ? 'border-text' : 'border-ink')}
              style={{ left: pct((c.start + c.end) / 2), background: colour }}
            >
              {many ? c.notes.length : ''}
            </button>
          );
        })}
      </div>
      <div aria-hidden className="flex justify-between text-[10px] text-muted"><span>0:00</span><span>{formatTimecode(runtime)}</span></div>
    </div>
  );
}

/** The colour key under the timeline, so each colour also has its name. */
export function TimelineKey({ categories }: { categories: InsightCategory[] }) {
  const { t } = useT('insight');
  return (
    <ul aria-label={t('Timeline.key')} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {categories.map((c) => <li key={c.key} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: categoryColour(categories, c.key) }} />{categoryName(c)}</li>)}
    </ul>
  );
}
