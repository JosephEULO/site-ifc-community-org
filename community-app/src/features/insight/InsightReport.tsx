/**
 * Rough Cuts Insight, part 2 (Joey, 2026-11-14): the filmmaker's report on one version, in four tabs.
 * - Summary: per category, how many people wrote about it and how it landed, each share with its denominator.
 * - Grid: viewers down the side, categories across; click a cell for the notes behind it.
 * - Heatmap: where in the film the notes gather, by how many different people; click a stretch to jump there.
 * - Notes: every note, searchable, sortable and filterable.
 * Only the film's owner sees this (the database gives nobody else the notes). Counts are people, not notes, and
 * silence is never counted as approval; see ./report.ts.
 */
import clsx from 'clsx';
import { useState } from 'react';
import { formatTimecode, parseTimecode, SENTIMENT_LABELS, type InsightCategory, type InsightFilm, type InsightNote, type Sentiment } from '@/core/collab';
import { Avatar, Button, panelId, tabId, TabList } from '@/design-system';
import { inputClass, labelClass } from '../admin/AdminDialog';
import { NoteItem, questionText, SENTIMENTS } from './NoteParts';
import {
  buildMatrix, CELL_ICON, CELL_LABEL, describeBin, filterNotes, heatmap, hotSpots, NO_FILTER, rangeLabel, share, summarize,
  type Bin, type Cell, type CellKind, type NoteFilter, type NoteSort,
} from './report';
import { categoryColour, categoryLabel } from './Timeline';

const TABS = ['Summary', 'Grid', 'Heatmap', 'Notes'] as const;
type Tab = (typeof TABS)[number];

const CELL_TONE: Record<CellKind, string> = {
  positive: 'border-success/50 bg-success/15 text-success',
  concern: 'border-danger/50 bg-danger/15 text-danger',
  mixed: 'border-tungsten/50 bg-tungsten/15 text-tungsten',
  split: 'border-tungsten/50 bg-tungsten/15 text-tungsten',
  none: 'border-line bg-surface-2 text-muted',
};

export function InsightReport({ info, notes, categories, runtime, opened, versionLabel, onSeek }: {
  info: InsightFilm; notes: InsightNote[]; categories: InsightCategory[]; runtime: number;
  /** People who opened this version; null when not known. */
  opened: number | null;
  versionLabel: string; onSeek: (t: number) => void;
}) {
  const [tab, setTab] = useState<Tab>('Summary');
  const [focus, setFocus] = useState<{ title: string; notes: InsightNote[] } | null>(null);
  const label = (key: string) => categoryLabel(categories, key);
  const show = (title: string, list: InsightNote[]) => setFocus({ title, notes: list });
  return (
    <div className="mt-4">
      <TabList tabs={TABS} current={tab} onChange={(t) => { setTab(t); setFocus(null); }} label={`Report on ${versionLabel}`} />
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="pt-4">
        {tab === 'Summary' && <SummaryView notes={notes} categories={categories} runtime={runtime} opened={opened} label={label} onSeek={onSeek} onShow={show} />}
        {tab === 'Grid' && <GridView notes={notes} categories={categories} onShow={show} />}
        {tab === 'Heatmap' && <HeatmapView notes={notes} categories={categories} runtime={runtime} label={label} onSeek={onSeek} onShow={show} />}
        {tab === 'Notes' && <NotesView info={info} notes={notes} categories={categories} label={label} onSeek={onSeek} />}
      </div>
      {focus && (
        <section aria-label={focus.title} className="mt-4 border border-tungsten/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{focus.title}</h3>
            <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setFocus(null)}>Close</Button>
          </div>
          {focus.notes.length
            ? <ul className="mt-2 flex flex-col gap-2">{focus.notes.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer onSeek={onSeek} />)}</ul>
            : <p className="mt-2 text-sm text-muted">No notes here.</p>}
        </section>
      )}
    </div>
  );
}

// Summary ----------------------------------------------------------------------------------------------------------------

function SummaryView({ notes, categories, runtime, opened, label, onSeek, onShow }: {
  notes: InsightNote[]; categories: InsightCategory[]; runtime: number; opened: number | null; label: (k: string) => string;
  onSeek: (t: number) => void; onShow: (title: string, notes: InsightNote[]) => void;
}) {
  const s = summarize(notes, categories, opened);
  const spots = hotSpots(heatmap(notes, runtime));
  if (!s.respondents) return <p className="text-sm text-muted">{opened ? `${opened} ${opened === 1 ? 'person has' : 'people have'} opened this cut, but nobody has left a note yet.` : 'No notes yet. The summary fills in as viewers leave notes.'}</p>;
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="border border-line p-3"><dt className="text-xs text-muted">Opened this cut</dt><dd className="font-display text-2xl">{opened ?? '?'}</dd></div>
        <div className="border border-line p-3"><dt className="text-xs text-muted">Left notes</dt><dd className="font-display text-2xl">{s.respondents}</dd></div>
        <div className="border border-line p-3"><dt className="text-xs text-muted">Notes</dt><dd className="font-display text-2xl">{s.notes}</dd></div>
      </dl>
      <p className="text-sm text-muted">
        Counts are people, not notes: six notes on pacing from one viewer are one viewer. “No note” means they wrote about other things, not that this
        part works. A point only one person raised can still matter; open any row to read the notes.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <caption className="sr-only">Each category: how many viewers wrote about it and how it landed with them</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="py-2 pr-3 font-medium">Category</th>
              <th scope="col" className="px-2 py-2 font-medium">Wrote about it</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.positive} </span>Works</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.concern} </span>Concern</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.mixed} </span>Mixed or split</th>
              <th scope="col" className="px-2 py-2 font-medium">Raised a concern</th>
              <th scope="col" className="px-2 py-2 font-medium">No note</th>
              <th scope="col" className="px-2 py-2 font-medium">Rating</th>
            </tr>
          </thead>
          <tbody>
            {s.categories.map((c) => (
              <tr key={c.key} className="border-b border-line/60 align-top">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  <button type="button" className="flex items-center gap-1.5 text-left hover:text-tungsten" onClick={() => onShow(`${c.label}: every note`, notes.filter((n) => n.categoryKey === c.key))}>
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: categoryColour(categories, c.key) }} />{c.label}
                  </button>
                </th>
                <td className="px-2 py-2">{share(c.respondents, s.respondents)}<span className="block text-xs text-muted">{c.notes} {c.notes === 1 ? 'note' : 'notes'}</span></td>
                <td className="px-2 py-2">{c.works}</td>
                <td className="px-2 py-2">{c.concern}</td>
                <td className="px-2 py-2">{c.mixed + c.split}</td>
                <td className="px-2 py-2">
                  {c.respondents ? <><strong className={clsx(c.raisedConcern && 'text-danger')}>{share(c.raisedConcern, c.respondents)}</strong><span className="block text-xs text-muted">of those who wrote about it; {share(c.raisedConcern, s.respondents)} of everyone who left notes</span></> : '–'}
                </td>
                <td className="px-2 py-2">{c.noNote}</td>
                <td className="px-2 py-2">{c.avgRating === null ? '–' : <>{c.avgRating.toFixed(1)} of 5<span className="block text-xs text-muted">from {c.ratedBy} {c.ratedBy === 1 ? 'viewer' : 'viewers'}</span></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-labelledby="hot-spots">
        <h3 id="hot-spots" className="text-sm font-semibold">Moments most people noted</h3>
        {spots.length ? (
          <ul className="mt-2 flex flex-col gap-2">
            {spots.map((b) => <HotSpot key={b.start} bin={b} label={label} onSeek={onSeek} onShow={onShow} />)}
          </ul>
        ) : <p className="mt-1 text-sm text-muted">No moment has notes from two or more people yet.</p>}
      </section>
    </div>
  );
}

function HotSpot({ bin, label, onSeek, onShow }: { bin: Bin; label: (k: string) => string; onSeek: (t: number) => void; onShow: (title: string, notes: InsightNote[]) => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-line p-2 text-sm">
      <span className="font-medium">{rangeLabel(bin)}</span>
      <span>{bin.viewers} viewers{bin.concernViewers ? `, ${bin.concernViewers} with a concern` : ''}</span>
      <span className="text-muted">{bin.categories.map(label).join(', ')}</span>
      <span className="ml-auto flex gap-1">
        <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onSeek(bin.start)}>Jump there</Button>
        <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onShow(`Notes from ${rangeLabel(bin)}`, bin.notes)}>Read notes</Button>
      </span>
    </li>
  );
}

// Grid --------------------------------------------------------------------------------------------------------------------

function GridView({ notes, categories, onShow }: { notes: InsightNote[]; categories: InsightCategory[]; onShow: (title: string, notes: InsightNote[]) => void }) {
  const m = buildMatrix(notes, categories);
  if (!m.viewers.length) return <p className="text-sm text-muted">No notes yet. Each viewer gets a row here once they leave one.</p>;
  const describe = (name: string, cat: string, c: Cell) => c.kind === 'none' ? `${name}, ${cat}: no note` : `${name}, ${cat}: ${CELL_LABEL[c.kind]}, ${c.notes.length} ${c.notes.length === 1 ? 'note' : 'notes'}${c.avgRating !== null ? `, rated ${c.avgRating.toFixed(1)}` : ''}`;
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="What the colours mean" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {(['positive', 'concern', 'mixed', 'split', 'none'] as CellKind[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span aria-hidden className={clsx('grid size-5 place-items-center border text-[11px] font-bold', CELL_TONE[k])}>{CELL_ICON[k]}</span>{CELL_LABEL[k]}{k === 'split' ? ' (their notes disagree)' : ''}</li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table className="border-collapse text-sm">
          <caption className="sr-only">Each viewer’s notes by category</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-surface py-2 pr-3 text-left text-xs font-medium text-muted">Viewer</th>
              {m.categories.map((c) => <th key={c.key} scope="col" className="px-1 py-2 text-left align-bottom text-xs font-medium text-muted"><span className="block max-w-24">{c.label}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {m.viewers.map((v) => (
              <tr key={v.id}>
                <th scope="row" className="sticky left-0 bg-surface py-1 pr-3 text-left font-medium"><span className="flex items-center gap-2 whitespace-nowrap"><Avatar member={v} size="sm" />{v.displayName}</span></th>
                {m.categories.map((c) => {
                  const cell = m.cells[v.id]![c.key]!;
                  const text = describe(v.displayName, c.label, cell);
                  return (
                    <td key={c.key} className="p-1">
                      <button type="button" title={text} aria-label={text} disabled={cell.kind === 'none'}
                        onClick={() => onShow(`${v.displayName} on ${c.label}`, cell.notes)}
                        className={clsx('flex h-9 w-full min-w-16 items-center justify-center gap-1 border text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten', CELL_TONE[cell.kind], cell.kind !== 'none' && 'hover:brightness-125')}>
                        <span aria-hidden>{CELL_ICON[cell.kind]}</span>
                        {cell.notes.length > 1 && <span aria-hidden className="text-[10px]">×{cell.notes.length}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Heatmap ------------------------------------------------------------------------------------------------------------------

function HeatmapView({ notes, categories, runtime, label, onSeek, onShow }: {
  notes: InsightNote[]; categories: InsightCategory[]; runtime: number; label: (k: string) => string;
  onSeek: (t: number) => void; onShow: (title: string, notes: InsightNote[]) => void;
}) {
  const [category, setCategory] = useState('');
  const [sentiment, setSentiment] = useState<'' | Sentiment>('');
  const shown = notes.filter((n) => (!category || n.categoryKey === category) && (!sentiment || n.sentiment === sentiment));
  const bins = heatmap(shown, runtime);
  const most = Math.max(1, ...bins.map((b) => b.viewers));
  const untimed = shown.filter((n) => n.atSeconds === null).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={labelClass}>Category<select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}><option value="">All categories</option>{categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        <label className={labelClass}>How it landed<select value={sentiment} onChange={(e) => setSentiment(e.target.value as '' | Sentiment)} className={inputClass}><option value="">All</option>{SENTIMENTS.map((s) => <option key={s} value={s}>{SENTIMENT_LABELS[s]}</option>)}</select></label>
      </div>
      <p className="text-sm text-muted">Each block is a stretch of the film. The stronger it glows, the more different people left notes there (several notes from one person count once). Click a block to jump there and read its notes.</p>
      <div role="group" aria-label={`Heatmap, ${formatTimecode(runtime)} long`} className="flex h-14 items-stretch gap-px">
        {bins.map((b) => {
          const text = describeBin(b, label);
          const hot = b.viewers / most;
          return (
            <button key={b.start} type="button" title={text} aria-label={text} disabled={!b.notes.length}
              onClick={() => { onSeek(b.start); onShow(`Notes from ${rangeLabel(b)}`, b.notes); }}
              className="relative flex-1 border-0 p-0 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-tungsten"
              style={{ background: b.notes.length ? `color-mix(in srgb, var(--color-tungsten) ${Math.round(20 + hot * 80)}%, transparent)` : 'var(--color-surface-2)' }}>
              {b.concernViewers > 0 && <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-danger" style={{ opacity: 0.4 + 0.6 * (b.concernViewers / most) }} />}
              {b.viewers > 1 && <span aria-hidden className="absolute inset-x-0 bottom-0.5 text-center text-[9px] font-bold" style={{ color: hot > 0.6 ? 'var(--color-ink)' : 'var(--color-text)' }}>{b.viewers}</span>}
            </button>
          );
        })}
      </div>
      <div aria-hidden className="flex justify-between text-[10px] text-muted"><span>0:00</span><span>{formatTimecode(Math.round(runtime / 2))}</span><span>{formatTimecode(runtime)}</span></div>
      <p className="text-xs text-muted"><span aria-hidden className="mr-1 inline-block h-1 w-4 bg-danger align-middle" />A red edge means someone raised a concern there. The number is how many different people.{untimed ? ` ${untimed} ${untimed === 1 ? 'note has' : 'notes have'} no time and ${untimed === 1 ? 'isn’t' : 'aren’t'} on the heatmap.` : ''}</p>
    </div>
  );
}

// Notes ---------------------------------------------------------------------------------------------------------------------

const SORTS: { id: NoteSort; label: string }[] = [
  { id: 'time', label: 'Time in the film' }, { id: 'newest', label: 'Newest first' }, { id: 'category', label: 'Category' },
  { id: 'viewer', label: 'Viewer' }, { id: 'rating', label: 'Rating, highest first' },
];

function NotesView({ info, notes, categories, label, onSeek }: { info: InsightFilm; notes: InsightNote[]; categories: InsightCategory[]; label: (k: string) => string; onSeek: (t: number) => void }) {
  const [f, setF] = useState<NoteFilter>(NO_FILTER);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const put = <K extends keyof NoteFilter>(k: K, v: NoteFilter[K]) => setF((x) => ({ ...x, [k]: v }));
  const viewers = [...new Map(notes.map((n) => [n.viewer.id, n.viewer])).values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
  const filter = { ...f, from: from.trim() ? parseTimecode(from) : null, to: to.trim() ? parseTimecode(to) : null };
  const shown = filterNotes(notes, filter, label, (n) => questionText(info, n.configId, n.questionId));
  const filtered = JSON.stringify(f) !== JSON.stringify(NO_FILTER) || from || to;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className={`${labelClass} sm:col-span-2`}>Search<input type="search" value={f.text} onChange={(e) => put('text', e.target.value)} className={inputClass} placeholder="Words in a note, a viewer’s name" /></label>
        <label className={labelClass}>Sort<select value={f.sort} onChange={(e) => put('sort', e.target.value as NoteSort)} className={inputClass}>{SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className={labelClass}>Category<select value={f.category} onChange={(e) => put('category', e.target.value)} className={inputClass}><option value="">All categories</option>{categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        <label className={labelClass}>Viewer<select value={f.viewerId} onChange={(e) => put('viewerId', e.target.value)} className={inputClass}><option value="">All viewers</option>{viewers.map((v) => <option key={v.id} value={v.id}>{v.displayName}</option>)}</select></label>
        <label className={labelClass}>How it landed<select value={f.sentiment} onChange={(e) => put('sentiment', e.target.value as '' | Sentiment)} className={inputClass}><option value="">All</option>{SENTIMENTS.map((s) => <option key={s} value={s}>{SENTIMENT_LABELS[s]}</option>)}</select></label>
        <label className={labelClass}>From (time)<input value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} placeholder="4:00" inputMode="numeric" /></label>
        <label className={labelClass}>To (time)<input value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} placeholder="5:30" inputMode="numeric" /></label>
        {filtered && <div className="flex items-end"><Button type="button" variant="ghost" onClick={() => { setF(NO_FILTER); setFrom(''); setTo(''); }}>Clear filters</Button></div>}
      </div>
      <p role="status" className="text-sm text-muted">{shown.length === notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}` : `${shown.length} of ${notes.length} notes`}</p>
      {shown.length ? <ul className="flex flex-col gap-2">{shown.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer onSeek={onSeek} />)}</ul>
        : <p className="text-sm text-muted">{notes.length ? 'No notes match those filters.' : 'No notes yet. They’ll appear here, and as dots on the timeline, as viewers leave them.'}</p>}
    </div>
  );
}
