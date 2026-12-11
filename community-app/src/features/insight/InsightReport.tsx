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
import { formatTimecode, parseTimecode, type InsightCategory, type InsightFilm, type InsightNote, type Sentiment } from '@/core/collab';
import { fmtNumber, useT } from '@/core/i18n';
import { Avatar, Button, panelId, tabId } from '@/design-system';
import { inputClass, labelClass } from '../admin/AdminDialog';
import { LabelledTabList } from '../live/LabelledTabList';
import { NoteItem, questionText, SENTIMENTS } from './NoteParts';
import {
  buildMatrix, CELL_ICON, cellLabel, describeBin, filterNotes, heatmap, hotSpots, NO_FILTER, rangeLabel, share, summarize,
  type Bin, type Cell, type CellKind, type NoteFilter, type NoteSort,
} from './report';
import { categoryName, sentimentLabel } from './labels';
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
  const { t } = useT('insight');
  const [tab, setTab] = useState<Tab>('Summary');
  const [focus, setFocus] = useState<{ title: string; notes: InsightNote[] } | null>(null);
  const label = (key: string) => categoryLabel(categories, key);
  const show = (title: string, list: InsightNote[]) => setFocus({ title, notes: list });
  return (
    <div className="mt-4">
      <LabelledTabList tabs={TABS} current={tab} onChange={(x) => { setTab(x); setFocus(null); }} label={t('InsightReport.label', { version: versionLabel })} labelOf={(x) => t(`InsightReport.tabs.${x}`)} />
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="pt-4">
        {tab === 'Summary' && <SummaryView notes={notes} categories={categories} runtime={runtime} opened={opened} label={label} onSeek={onSeek} onShow={show} />}
        {tab === 'Grid' && <GridView notes={notes} categories={categories} onShow={show} />}
        {tab === 'Heatmap' && <HeatmapView notes={notes} categories={categories} runtime={runtime} label={label} onSeek={onSeek} onShow={show} />}
        {tab === 'Notes' && <NotesView info={info} notes={notes} categories={categories} label={label} onSeek={onSeek} />}
      </div>
      {focus && (
        <section aria-label={focus.title} className="mt-4 border border-tungsten/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 break-words text-sm font-semibold">{focus.title}</h3>
            <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setFocus(null)}>{t('common:close')}</Button>
          </div>
          {focus.notes.length
            ? <ul className="mt-2 flex flex-col gap-2">{focus.notes.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer onSeek={onSeek} />)}</ul>
            : <p className="mt-2 text-sm text-muted">{t('InsightReport.noneHere')}</p>}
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
  const { t } = useT('insight');
  const s = summarize(notes, categories, opened);
  const spots = hotSpots(heatmap(notes, runtime));
  if (!s.respondents) return <p className="text-sm text-muted">{opened ? t('SummaryView.openedNoNotes', { count: opened }) : t('SummaryView.empty')}</p>;
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="border border-line p-3"><dt className="text-xs text-muted">{t('SummaryView.opened')}</dt><dd className="font-display text-2xl">{opened ?? '?'}</dd></div>
        <div className="border border-line p-3"><dt className="text-xs text-muted">{t('SummaryView.leftNotes')}</dt><dd className="font-display text-2xl">{s.respondents}</dd></div>
        <div className="border border-line p-3"><dt className="text-xs text-muted">{t('SummaryView.notes')}</dt><dd className="font-display text-2xl">{s.notes}</dd></div>
      </dl>
      <p className="text-sm text-muted">{t('SummaryView.explain')}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <caption className="sr-only">{t('SummaryView.caption')}</caption>
          <thead>
            <tr className="border-b border-line text-start text-xs text-muted">
              <th scope="col" className="py-2 pe-3 font-medium">{t('SummaryView.category')}</th>
              <th scope="col" className="px-2 py-2 font-medium">{t('SummaryView.wroteAbout')}</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.positive} </span>{cellLabel('positive')}</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.concern} </span>{cellLabel('concern')}</th>
              <th scope="col" className="px-2 py-2 font-medium"><span aria-hidden>{CELL_ICON.mixed} </span>{t('SummaryView.mixedOrSplit')}</th>
              <th scope="col" className="px-2 py-2 font-medium">{t('SummaryView.raisedConcern')}</th>
              <th scope="col" className="px-2 py-2 font-medium">{cellLabel('none')}</th>
              <th scope="col" className="px-2 py-2 font-medium">{t('SummaryView.rating')}</th>
            </tr>
          </thead>
          <tbody>
            {s.categories.map((c) => (
              <tr key={c.key} className="border-b border-line/60 align-top">
                <th scope="row" className="py-2 pe-3 text-start font-medium">
                  <button type="button" className="flex items-center gap-1.5 text-start hover:text-tungsten" onClick={() => onShow(t('SummaryView.everyNote', { category: label(c.key) }), notes.filter((n) => n.categoryKey === c.key))}>
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: categoryColour(categories, c.key) }} />{label(c.key)}
                  </button>
                </th>
                <td className="px-2 py-2">{share(c.respondents, s.respondents)}<span className="block text-xs text-muted">{t('Count.notes', { count: c.notes })}</span></td>
                <td className="px-2 py-2">{c.works}</td>
                <td className="px-2 py-2">{c.concern}</td>
                <td className="px-2 py-2">{c.mixed + c.split}</td>
                <td className="px-2 py-2">
                  {c.respondents ? <><strong className={clsx(c.raisedConcern && 'text-danger')}>{share(c.raisedConcern, c.respondents)}</strong><span className="block text-xs text-muted">{t('SummaryView.concernOf', { share: share(c.raisedConcern, s.respondents) })}</span></> : '–'}
                </td>
                <td className="px-2 py-2">{c.noNote}</td>
                <td className="px-2 py-2">{c.avgRating === null ? '–' : <>{t('SummaryView.ratingOf5', { rating: fmtNumber(c.avgRating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}<span className="block text-xs text-muted">{t('SummaryView.ratedBy', { viewers: t('Count.viewers', { count: c.ratedBy }) })}</span></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-labelledby="hot-spots">
        <h3 id="hot-spots" className="text-sm font-semibold">{t('SummaryView.hotSpots')}</h3>
        {spots.length ? (
          <ul className="mt-2 flex flex-col gap-2">
            {spots.map((b) => <HotSpot key={b.start} bin={b} label={label} onSeek={onSeek} onShow={onShow} />)}
          </ul>
        ) : <p className="mt-1 text-sm text-muted">{t('SummaryView.noHotSpots')}</p>}
      </section>
    </div>
  );
}

function HotSpot({ bin, label, onSeek, onShow }: { bin: Bin; label: (k: string) => string; onSeek: (t: number) => void; onShow: (title: string, notes: InsightNote[]) => void }) {
  const { t } = useT('insight');
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-line p-2 text-sm">
      <span className="font-medium">{rangeLabel(bin)}</span>
      <span>{bin.concernViewers ? t('HotSpot.viewersConcern', { viewers: t('Count.viewers', { count: bin.viewers }), count: bin.concernViewers }) : t('Count.viewers', { count: bin.viewers })}</span>
      <span className="text-muted">{bin.categories.map(label).join(', ')}</span>
      <span className="ms-auto flex flex-wrap gap-1">
        <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onSeek(bin.start)}>{t('HotSpot.jump')}</Button>
        <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onShow(t('HotSpot.notesFrom', { range: rangeLabel(bin) }), bin.notes)}>{t('HotSpot.read')}</Button>
      </span>
    </li>
  );
}

// Grid --------------------------------------------------------------------------------------------------------------------

function GridView({ notes, categories, onShow }: { notes: InsightNote[]; categories: InsightCategory[]; onShow: (title: string, notes: InsightNote[]) => void }) {
  const { t } = useT('insight');
  const m = buildMatrix(notes, categories);
  if (!m.viewers.length) return <p className="text-sm text-muted">{t('GridView.empty')}</p>;
  const describe = (name: string, cat: string, c: Cell) => c.kind === 'none'
    ? t('GridView.cellNone', { name, category: cat })
    : c.avgRating !== null
      ? t('GridView.cellRated', { name, category: cat, kind: cellLabel(c.kind), notes: t('Count.notes', { count: c.notes.length }), rating: fmtNumber(c.avgRating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
      : t('GridView.cell', { name, category: cat, kind: cellLabel(c.kind), notes: t('Count.notes', { count: c.notes.length }) });
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={t('GridView.legend')} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {(['positive', 'concern', 'mixed', 'split', 'none'] as CellKind[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span aria-hidden className={clsx('grid size-5 place-items-center border text-[11px] font-bold', CELL_TONE[k])}>{CELL_ICON[k]}</span>{k === 'split' ? t('GridView.splitMeans', { label: cellLabel(k) }) : cellLabel(k)}</li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table className="border-collapse text-sm">
          <caption className="sr-only">{t('GridView.caption')}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky start-0 bg-surface py-2 pe-3 text-start text-xs font-medium text-muted">{t('GridView.viewer')}</th>
              {m.categories.map((c) => <th key={c.key} scope="col" className="px-1 py-2 text-start align-bottom text-xs font-medium text-muted"><span className="block max-w-24 break-words">{categoryName(c)}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {m.viewers.map((v) => (
              <tr key={v.id}>
                <th scope="row" className="sticky start-0 bg-surface py-1 pe-3 text-start font-medium"><span className="flex items-center gap-2 whitespace-nowrap"><Avatar member={v} size="sm" />{v.displayName}</span></th>
                {m.categories.map((c) => {
                  const cell = m.cells[v.id]![c.key]!;
                  const text = describe(v.displayName, categoryName(c), cell);
                  return (
                    <td key={c.key} className="p-1">
                      <button type="button" title={text} aria-label={text} disabled={cell.kind === 'none'}
                        onClick={() => onShow(t('GridView.on', { name: v.displayName, category: categoryName(c) }), cell.notes)}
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
  const { t } = useT('insight');
  const [category, setCategory] = useState('');
  const [sentiment, setSentiment] = useState<'' | Sentiment>('');
  const shown = notes.filter((n) => (!category || n.categoryKey === category) && (!sentiment || n.sentiment === sentiment));
  const bins = heatmap(shown, runtime);
  const most = Math.max(1, ...bins.map((b) => b.viewers));
  const untimed = shown.filter((n) => n.atSeconds === null).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={labelClass}>{t('Filters.category')}<select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}><option value="">{t('Filters.allCategories')}</option>{categories.map((c) => <option key={c.key} value={c.key}>{categoryName(c)}</option>)}</select></label>
        <label className={labelClass}>{t('Filters.howLanded')}<select value={sentiment} onChange={(e) => setSentiment(e.target.value as '' | Sentiment)} className={inputClass}><option value="">{t('common:all')}</option>{SENTIMENTS.map((s) => <option key={s} value={s}>{sentimentLabel(s)}</option>)}</select></label>
      </div>
      <p className="text-sm text-muted">{t('HeatmapView.explain')}</p>
      <div role="group" aria-label={t('HeatmapView.label', { length: formatTimecode(runtime) })} className="flex h-14 items-stretch gap-px">
        {bins.map((b) => {
          const text = describeBin(b, label);
          const hot = b.viewers / most;
          return (
            <button key={b.start} type="button" title={text} aria-label={text} disabled={!b.notes.length}
              onClick={() => { onSeek(b.start); onShow(t('HotSpot.notesFrom', { range: rangeLabel(b) }), b.notes); }}
              className="relative flex-1 border-0 p-0 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-tungsten"
              style={{ background: b.notes.length ? `color-mix(in srgb, var(--color-tungsten) ${Math.round(20 + hot * 80)}%, transparent)` : 'var(--color-surface-2)' }}>
              {b.concernViewers > 0 && <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-danger" style={{ opacity: 0.4 + 0.6 * (b.concernViewers / most) }} />}
              {b.viewers > 1 && <span aria-hidden className="absolute inset-x-0 bottom-0.5 text-center text-[9px] font-bold" style={{ color: hot > 0.6 ? 'var(--color-ink)' : 'var(--color-text)' }}>{b.viewers}</span>}
            </button>
          );
        })}
      </div>
      <div aria-hidden className="flex justify-between text-[10px] text-muted"><span>0:00</span><span>{formatTimecode(Math.round(runtime / 2))}</span><span>{formatTimecode(runtime)}</span></div>
      <p className="text-xs text-muted"><span aria-hidden className="me-1 inline-block h-1 w-4 bg-danger align-middle" />{t('HeatmapView.key')}{untimed ? ` ${t('HeatmapView.untimed', { count: untimed })}` : ''}</p>
    </div>
  );
}

// Notes ---------------------------------------------------------------------------------------------------------------------

const SORTS: NoteSort[] = ['time', 'newest', 'category', 'viewer', 'rating'];

function NotesView({ info, notes, categories, label, onSeek }: { info: InsightFilm; notes: InsightNote[]; categories: InsightCategory[]; label: (k: string) => string; onSeek: (t: number) => void }) {
  const { t } = useT('insight');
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
        <label className={`${labelClass} sm:col-span-2`}>{t('common:search')}<input type="search" value={f.text} onChange={(e) => put('text', e.target.value)} className={inputClass} placeholder={t('NotesView.searchPlaceholder')} /></label>
        <label className={labelClass}>{t('common:sort')}<select value={f.sort} onChange={(e) => put('sort', e.target.value as NoteSort)} className={inputClass}>{SORTS.map((s) => <option key={s} value={s}>{t(`NotesView.sorts.${s}`)}</option>)}</select></label>
        <label className={labelClass}>{t('Filters.category')}<select value={f.category} onChange={(e) => put('category', e.target.value)} className={inputClass}><option value="">{t('Filters.allCategories')}</option>{categories.map((c) => <option key={c.key} value={c.key}>{categoryName(c)}</option>)}</select></label>
        <label className={labelClass}>{t('GridView.viewer')}<select value={f.viewerId} onChange={(e) => put('viewerId', e.target.value)} className={inputClass}><option value="">{t('NotesView.allViewers')}</option>{viewers.map((v) => <option key={v.id} value={v.id}>{v.displayName}</option>)}</select></label>
        <label className={labelClass}>{t('Filters.howLanded')}<select value={f.sentiment} onChange={(e) => put('sentiment', e.target.value as '' | Sentiment)} className={inputClass}><option value="">{t('common:all')}</option>{SENTIMENTS.map((s) => <option key={s} value={s}>{sentimentLabel(s)}</option>)}</select></label>
        <label className={labelClass}>{t('NotesView.from')}<input value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} placeholder="4:00" inputMode="numeric" /></label>
        <label className={labelClass}>{t('NotesView.to')}<input value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} placeholder="5:30" inputMode="numeric" /></label>
        {filtered && <div className="flex items-end"><Button type="button" variant="ghost" onClick={() => { setF(NO_FILTER); setFrom(''); setTo(''); }}>{t('NotesView.clear')}</Button></div>}
      </div>
      <p role="status" className="text-sm text-muted">{shown.length === notes.length ? t('Count.notes', { count: notes.length }) : t('NotesView.someOf', { shown: shown.length, count: notes.length })}</p>
      {shown.length ? <ul className="flex flex-col gap-2">{shown.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer onSeek={onSeek} />)}</ul>
        : <p className="text-sm text-muted">{notes.length ? t('NotesView.noMatch') : t('NotesView.empty')}</p>}
    </div>
  );
}
