/** Pieces shared by the viewer's and the filmmaker's Insight views: how a note and its feeling are shown. */
import clsx from 'clsx';
import { formatTimecode, type InsightConfig, type InsightFilm, type InsightNote, type Sentiment } from '@/core/collab';
import { Button, Pill } from '@/design-system';
import { MemberChip } from '../collab/shared';
import { useT } from '@/core/i18n';
import { sentimentLabel } from './labels';
import { categoryColour, categoryLabel } from './Timeline';

export const SENTIMENT_ICON: Record<Sentiment, string> = { positive: '✓', concern: '!', mixed: '~' };
export const SENTIMENTS: Sentiment[] = ['positive', 'concern', 'mixed'];

export function SentimentPill({ sentiment }: { sentiment: Sentiment }) {
  useT('insight');
  return (
    <span className={clsx('inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]',
      sentiment === 'positive' ? 'border-success/40 text-success' : sentiment === 'concern' ? 'border-danger/40 text-danger' : 'border-tungsten/40 text-tungsten')}>
      <span aria-hidden>{SENTIMENT_ICON[sentiment]}</span>{sentimentLabel(sentiment)}
    </span>
  );
}

/** Every category a note could belong to: the newest set first, then any from earlier sets. */
export function allCategories(info: InsightFilm) {
  const seen = new Map<string, InsightConfig['categories'][number]>();
  for (const c of [...info.configs].reverse().flatMap((x) => x.categories)) if (!seen.has(c.key)) seen.set(c.key, c);
  return [...seen.values()];
}
export const questionText = (info: InsightFilm, configId: string, questionId: string | null) =>
  questionId ? info.configs.find((c) => c.id === configId)?.questions.find((q) => q.id === questionId)?.text ?? null : null;

export function NoteItem({ note, info, showViewer, onSeek, actions }: { note: InsightNote; info: InsightFilm; showViewer: boolean; onSeek: (t: number) => void; actions?: React.ReactNode }) {
  const { t } = useT('insight');
  const cats = allCategories(info);
  const q = questionText(info, note.configId, note.questionId);
  return (
    <li className={clsx('border border-line p-3', note.hidden && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2">
        {showViewer && <MemberChip member={note.viewer} />}
        <span className="inline-flex items-center gap-1.5 text-xs font-medium"><span aria-hidden className="size-2.5 rounded-full" style={{ background: categoryColour(cats, note.categoryKey) }} />{categoryLabel(cats, note.categoryKey)}</span>
        <SentimentPill sentiment={note.sentiment} />
        {note.rating !== null && <span className="text-xs text-muted">{t('NoteItem.rated', { rating: note.rating })}</span>}
        {note.atSeconds !== null && <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onSeek(note.atSeconds!)}>{t('NoteItem.at', { time: formatTimecode(note.atSeconds) })}<span className="sr-only">{t('NoteItem.jump')}</span></Button>}
        {note.hidden && <Pill>{t('NoteItem.hidden')}</Pill>}
        {actions && <span className="ms-auto flex flex-wrap gap-1">{actions}</span>}
      </div>
      {q && <p className="mt-2 text-xs text-muted">{t('NoteItem.answering', { question: q })}</p>}
      <p className="mt-1 whitespace-pre-line text-sm">{note.body}</p>
    </li>
  );
}
