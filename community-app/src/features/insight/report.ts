/**
 * Rough Cuts Insight, part 2 (Joey, 2026-11-14): the filmmaker's reading of the notes on one version. Everything here
 * is worked out from the notes the filmmaker can already read; nothing is guessed or invented.
 *
 * The rules the spec sets, kept in one place so they're tested:
 * - Consensus counts people, not notes. Six pacing notes from one viewer are one viewer on pacing.
 * - Silence is not approval. A viewer who left notes but none on a category is "no note on this", never "works".
 * - Every share names its denominator: viewers who wrote about the category, everyone who left notes, or everyone
 *   who opened the version.
 * - A viewer's notes in one category that disagree make a "split" cell, never a silently picked side.
 * - Frequency is not correctness: a point only one viewer raised is still listed.
 */
import { formatTimecode, type InsightCategory, type InsightNote, type MemberCard, type Sentiment } from '@/core/collab';
import { t } from '@/core/i18n';

export type CellKind = Sentiment | 'split' | 'none';
/** A cell's word on screen ("Works", "Split", ...), in the member's language. Call it while rendering. */
export const cellLabel = (k: CellKind): string => t(`insight:Cell.${k}`);
export const CELL_ICON: Record<CellKind, string> = { positive: '✓', concern: '!', mixed: '~', split: '±', none: '·' };

/** One viewer's notes in one category, summed up. */
export interface Cell {
  kind: CellKind;
  notes: InsightNote[];
  /** Notes by how they landed (notes, not people: this is one person). */
  counts: Record<Sentiment, number>;
  avgRating: number | null;
}

const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function classify(notes: InsightNote[]): CellKind {
  const kinds = new Set(notes.map((n) => n.sentiment));
  if (!kinds.size) return 'none';
  return kinds.size === 1 ? [...kinds][0]! : 'split';
}

export function cellOf(notes: InsightNote[]): Cell {
  const counts: Record<Sentiment, number> = { positive: 0, concern: 0, mixed: 0 };
  for (const n of notes) counts[n.sentiment]++;
  return { kind: classify(notes), notes, counts, avgRating: average(notes.flatMap((n) => (n.rating === null ? [] : [n.rating]))) };
}

/** Everyone who left at least one note, in name order. */
export function respondents(notes: InsightNote[]): MemberCard[] {
  return [...new Map(notes.map((n) => [n.viewer.id, n.viewer])).values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** The categories to show: the newest set's, then any older ones that still have notes. */
export function reportCategories(current: InsightCategory[], all: InsightCategory[], notes: InsightNote[]): InsightCategory[] {
  const used = new Set(notes.map((n) => n.categoryKey));
  return [...current, ...all.filter((c) => used.has(c.key) && !current.some((x) => x.key === c.key))];
}

export interface Matrix { viewers: MemberCard[]; categories: InsightCategory[]; cells: Record<string, Record<string, Cell>> }

/** Rows are viewers, columns are categories; every note stays in its cell. */
export function buildMatrix(notes: InsightNote[], categories: InsightCategory[]): Matrix {
  const viewers = respondents(notes);
  const cells: Matrix['cells'] = {};
  for (const v of viewers) {
    cells[v.id] = {};
    for (const c of categories) cells[v.id]![c.key] = cellOf(notes.filter((n) => n.viewer.id === v.id && n.categoryKey === c.key));
  }
  return { viewers, categories, cells };
}

export interface CategorySummary {
  key: string; label: string;
  /** Viewers who left at least one note on this category. */
  respondents: number;
  /** Each viewer once, by how their notes on it landed. These add up to respondents. */
  works: number; concern: number; mixed: number; split: number;
  /** Viewers with at least one concern here (concern-only plus split ones that include a concern). */
  raisedConcern: number;
  /** Viewers who left notes on the film but none on this category. Not counted as approval. */
  noNote: number;
  notes: number;
  /** The average of each viewer's own average, so a prolific viewer counts once. */
  avgRating: number | null;
  ratedBy: number;
}

export interface Summary {
  /** People who opened this version (null when not known). */
  opened: number | null;
  /** People who left at least one note. */
  respondents: number;
  notes: number;
  categories: CategorySummary[];
}

export function summarize(notes: InsightNote[], categories: InsightCategory[], opened: number | null): Summary {
  const m = buildMatrix(notes, categories);
  const total = m.viewers.length;
  return {
    opened, respondents: total, notes: notes.length,
    categories: categories.map((c) => {
      const cells = m.viewers.map((v) => m.cells[v.id]![c.key]!).filter((x) => x.kind !== 'none');
      const ratings = cells.flatMap((x) => (x.avgRating === null ? [] : [x.avgRating]));
      return {
        key: c.key, label: c.label, respondents: cells.length,
        works: cells.filter((x) => x.kind === 'positive').length,
        concern: cells.filter((x) => x.kind === 'concern').length,
        mixed: cells.filter((x) => x.kind === 'mixed').length,
        split: cells.filter((x) => x.kind === 'split').length,
        raisedConcern: cells.filter((x) => x.counts.concern > 0).length,
        noNote: total - cells.length,
        notes: cells.reduce((a, x) => a + x.notes.length, 0),
        avgRating: average(ratings), ratedBy: ratings.length,
      };
    }),
  };
}

/** "3 of 5", with the share in whole percent when there is a denominator. */
export function share(n: number, of: number): string {
  return of ? t('insight:share', { n, of, pct: Math.round((n / of) * 100) }) : t('insight:shareNone', { n });
}

// The heatmap ------------------------------------------------------------------------------------------------------------

export interface Bin {
  start: number; end: number;
  notes: InsightNote[];
  /** Different people with a note in this stretch. */
  viewers: number;
  /** Different people with a concern in this stretch. */
  concernViewers: number;
  categories: string[];
  counts: Record<Sentiment, number>;
}

function binOf(notes: InsightNote[], start: number, end: number): Bin {
  const counts: Record<Sentiment, number> = { positive: 0, concern: 0, mixed: 0 };
  for (const n of notes) counts[n.sentiment]++;
  return {
    start, end, notes,
    viewers: new Set(notes.map((n) => n.viewer.id)).size,
    concernViewers: new Set(notes.filter((n) => n.sentiment === 'concern').map((n) => n.viewer.id)).size,
    categories: [...new Set(notes.map((n) => n.categoryKey))],
    counts,
  };
}

/** The film cut into even stretches (about 10 seconds for a 10-minute film), each with the timecoded notes in it. */
export function heatmap(notes: InsightNote[], runtime: number, binCount = Math.min(60, Math.max(12, Math.ceil(runtime / 10)))): Bin[] {
  const size = Math.max(1, runtime / binCount);
  const timed = notes.filter((n) => n.atSeconds !== null);
  return Array.from({ length: binCount }, (_, i) => {
    const start = Math.round(i * size);
    const end = i === binCount - 1 ? runtime : Math.round((i + 1) * size);
    return binOf(timed.filter((n) => n.atSeconds! >= start && (n.atSeconds! < end || (i === binCount - 1 && n.atSeconds! <= end))), start, end);
  });
}

/** Stretches where at least `min` different people left notes, neighbours joined, busiest first. */
export function hotSpots(bins: Bin[], min = 2, limit = 3): Bin[] {
  const out: Bin[] = [];
  let run: Bin[] = [];
  const flush = () => {
    if (!run.length) return;
    const merged = binOf(run.flatMap((b) => b.notes), run[0]!.start, run[run.length - 1]!.end);
    if (merged.viewers >= min) out.push(merged);
    run = [];
  };
  for (const b of bins) { if (b.notes.length) run.push(b); else flush(); }
  flush();
  return out.sort((a, b) => b.viewers - a.viewers || b.concernViewers - a.concernViewers || a.start - b.start).slice(0, limit);
}

export const rangeLabel = (b: { start: number; end: number }) => t('insight:range', { from: formatTimecode(b.start), to: formatTimecode(b.end) });

/** A bin in words, so the colour is never the only signal. */
export function describeBin(b: Bin, label: (key: string) => string): string {
  if (!b.notes.length) return t('insight:Bin.empty', { range: rangeLabel(b) });
  const feel = (['concern', 'positive', 'mixed'] as Sentiment[]).filter((s) => b.counts[s]).map((s) => t('insight:Bin.feel', { count: b.counts[s], label: cellLabel(s).toLowerCase() })).join(', ');
  return t('insight:Bin.described', {
    range: rangeLabel(b), notes: t('insight:Count.notes', { count: b.notes.length }), people: t('insight:Count.viewers', { count: b.viewers }),
    feel, categories: b.categories.map(label).join(', '),
  });
}

// The detailed list -------------------------------------------------------------------------------------------------------

export type NoteSort = 'time' | 'newest' | 'category' | 'viewer' | 'rating';
export interface NoteFilter { text: string; category: string; viewerId: string; sentiment: '' | Sentiment; from: number | null; to: number | null; sort: NoteSort }
export const NO_FILTER: NoteFilter = { text: '', category: '', viewerId: '', sentiment: '', from: null, to: null, sort: 'time' };

export function filterNotes(notes: InsightNote[], f: NoteFilter, label: (key: string) => string, question: (n: InsightNote) => string | null = () => null): InsightNote[] {
  const q = f.text.trim().toLowerCase();
  const out = notes.filter((n) => (!f.category || n.categoryKey === f.category) && (!f.viewerId || n.viewer.id === f.viewerId) && (!f.sentiment || n.sentiment === f.sentiment)
    && (f.from === null || (n.atSeconds !== null && n.atSeconds >= f.from)) && (f.to === null || (n.atSeconds !== null && n.atSeconds <= f.to))
    && (!q || [n.body, n.viewer.displayName, label(n.categoryKey), question(n) ?? ''].some((x) => x.toLowerCase().includes(q))));
  const time = (n: InsightNote) => n.atSeconds ?? Number.MAX_SAFE_INTEGER;
  const by: Record<NoteSort, (a: InsightNote, b: InsightNote) => number> = {
    time: (a, b) => time(a) - time(b) || a.createdAt.localeCompare(b.createdAt),
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    category: (a, b) => label(a.categoryKey).localeCompare(label(b.categoryKey)) || time(a) - time(b),
    viewer: (a, b) => a.viewer.displayName.localeCompare(b.viewer.displayName) || time(a) - time(b),
    rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || time(a) - time(b),
  };
  return [...out].sort(by[f.sort]);
}
