/**
 * Rough Cuts Insight on a film's page (Joey, 2026-11-14). Viewers watch and leave private notes at moments in the
 * film; each sees only their own. The filmmaker sees every note on the timeline and in a list they can filter, and can
 * change the questions or add a new cut. Moderators open the notes only through a separate, logged review.
 * The database enforces who reads what; this page only shows what it's given.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useRef, useState } from 'react';
import {
  addFilmVersion, deleteInsightNote, formatTimecode, getInsightFilm, hideInsightNote, listInsightNotes, moderateInsightNotes, parseTimecode,
  saveInsightNote, SENTIMENT_LABELS, setInsightConfig, type Film, type InsightConfig, type InsightFilm, type InsightNote, type Sentiment,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { Button, Pill, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MemberChip, shortDate } from '../collab/shared';
import { CategoryPicker, type PickedCategory, type PickedQuestion } from './CategoryPicker';
import { ScreeningPlayer, type PlayerControl } from './ScreeningPlayer';
import { categoryColour, categoryLabel, Timeline, TimelineKey, type Cluster } from './Timeline';

const SENTIMENT_ICON: Record<Sentiment, string> = { positive: '✓', concern: '!', mixed: '~' };
const SENTIMENTS: Sentiment[] = ['positive', 'concern', 'mixed'];

function SentimentPill({ sentiment }: { sentiment: Sentiment }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]',
      sentiment === 'positive' ? 'border-success/40 text-success' : sentiment === 'concern' ? 'border-danger/40 text-danger' : 'border-tungsten/40 text-tungsten')}>
      <span aria-hidden>{SENTIMENT_ICON[sentiment]}</span>{SENTIMENT_LABELS[sentiment]}
    </span>
  );
}

/** Every category a note could belong to: the newest set first, then any from earlier sets. */
function allCategories(info: InsightFilm) {
  const seen = new Map<string, InsightConfig['categories'][number]>();
  for (const c of [...info.configs].reverse().flatMap((x) => x.categories)) if (!seen.has(c.key)) seen.set(c.key, c);
  return [...seen.values()];
}
const questionText = (info: InsightFilm, configId: string, questionId: string | null) =>
  questionId ? info.configs.find((c) => c.id === configId)?.questions.find((q) => q.id === questionId)?.text ?? null : null;

export function InsightPanel({ film, children }: { film: Film; children?: React.ReactNode }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const me = viewer.member?.id;
  const { data: info, isLoading } = useQuery({ queryKey: ['insight-film', film.id, me, version], queryFn: () => getInsightFilm(viewer, film.id), placeholderData: (prev) => (prev?.filmId === film.id ? prev : undefined) });
  const { data: notes } = useQuery({ queryKey: ['insight-notes', film.id, me, version], queryFn: () => listInsightNotes(viewer, film.id), enabled: Boolean(info), placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === film.id ? prev : undefined) });
  const control = useRef<PlayerControl | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [selected, setSelected] = useState<Cluster | null>(null);
  const [seekNote, setSeekNote] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  if (isLoading) return <Skeleton className="h-80" />;
  if (!info) return null;
  const current = info.versions.find((v) => v.current) ?? info.versions[info.versions.length - 1]!;
  const shown = info.versions.find((v) => v.id === versionId) ?? current;
  const runtime = shown.runtimeSeconds ?? Math.max(60, ...(notes ?? []).map((n) => (n.atSeconds ?? 0) + 30));
  const versionNotes = (notes ?? []).filter((n) => n.versionId === shown.id);
  const categories = allCategories(info);
  const seek = (t: number) => {
    const moved = control.current?.seek(t) ?? false;
    setNow(t);
    setSeekNote(moved ? null : `The player can’t be moved from here. Skip to ${formatTimecode(t)} in the player.`);
  };
  return (
    <div>
      <ScreeningPlayer key={shown.id} url={shown.videoUrl} title={film.title} onTime={setNow} control={control} />
      <div className="px-6 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="tungsten">Rough Cuts Insight</Pill>
          {info.versions.length > 1 ? (
            <label className="flex items-center gap-2 text-sm">Version
              <select value={shown.id} onChange={(e) => { setVersionId(e.target.value); setSelected(null); }} className="border border-line bg-surface-2 px-2 py-1 text-sm">
                {info.versions.map((v) => <option key={v.id} value={v.id}>{v.label}{v.current ? ' (current)' : ''}</option>)}
              </select>
            </label>
          ) : <Pill>{shown.label}</Pill>}
          {[info.stage, info.format, info.genre].filter(Boolean).map((x) => <Pill key={x}>{x}</Pill>)}
          <span className="text-xs text-muted">{info.open ? (info.closesAt ? `Feedback open until ${shortDate(info.closesAt)}` : 'Feedback open') : info.opensAt && Date.parse(info.opensAt) > Date.now() ? `Feedback opens ${shortDate(info.opensAt)}` : info.isOwner ? 'Feedback closed' : 'Feedback is closed'}</span>
        </div>
        <Timeline notes={versionNotes} runtime={runtime} categories={categories} selected={selected} now={now}
          onSelect={(c) => { setSelected(c); seek(c.start); }} />
        <TimelineKey categories={info.config.categories} />
        <p role="status" className="mt-1 min-h-4 text-xs text-muted">{seekNote}</p>
        {children}
        {info.director && <p className="mt-2 text-sm text-muted">Directed by {info.director}</p>}
        {info.statement && <p className="mt-3 whitespace-pre-line border-l-2 border-tungsten pl-3 text-sm">{info.statement}</p>}
        {selected && <ClusterNotes cluster={selected} info={info} owner={info.isOwner} onSeek={seek} onClose={() => setSelected(null)} />}
        {info.isOwner
          ? <OwnerView film={film} info={info} notes={versionNotes} allNotes={notes ?? []} versionLabel={shown.label} onSeek={seek} />
          : <ViewerView film={film} info={info} notes={versionNotes} now={now} onSeek={seek} canWrite={Boolean(me) && info.open && shown.current} />}
        {canModerate(viewer) && !info.isOwner && <ModerationPanel film={film} info={info} />}
      </div>
    </div>
  );
}

function NoteItem({ note, info, showViewer, onSeek, actions }: { note: InsightNote; info: InsightFilm; showViewer: boolean; onSeek: (t: number) => void; actions?: React.ReactNode }) {
  const cats = allCategories(info);
  const q = questionText(info, note.configId, note.questionId);
  return (
    <li className={clsx('border border-line p-3', note.hidden && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2">
        {showViewer && <MemberChip member={note.viewer} />}
        <span className="inline-flex items-center gap-1.5 text-xs font-medium"><span aria-hidden className="size-2.5 rounded-full" style={{ background: categoryColour(cats, note.categoryKey) }} />{categoryLabel(cats, note.categoryKey)}</span>
        <SentimentPill sentiment={note.sentiment} />
        {note.rating !== null && <span className="text-xs text-muted">Rated {note.rating} of 5</span>}
        {note.atSeconds !== null && <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => onSeek(note.atSeconds!)}>At {formatTimecode(note.atSeconds)}<span className="sr-only">, jump there</span></Button>}
        {note.hidden && <Pill>Hidden by a moderator</Pill>}
        {actions && <span className="ml-auto flex gap-1">{actions}</span>}
      </div>
      {q && <p className="mt-2 text-xs text-muted">Answering: {q}</p>}
      <p className="mt-1 whitespace-pre-line text-sm">{note.body}</p>
    </li>
  );
}

function ClusterNotes({ cluster, info, owner, onSeek, onClose }: { cluster: Cluster; info: InsightFilm; owner: boolean; onSeek: (t: number) => void; onClose: () => void }) {
  return (
    <section aria-label={`Notes at ${formatTimecode(cluster.start)}`} className="mt-4 border border-tungsten/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">At {formatTimecode(cluster.start)}{cluster.end !== cluster.start ? ` to ${formatTimecode(cluster.end)}` : ''}</h3>
        <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={onClose}>Close</Button>
      </div>
      <ul className="mt-2 flex flex-col gap-2">{cluster.notes.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer={owner} onSeek={onSeek} />)}</ul>
    </section>
  );
}

// Viewers -------------------------------------------------------------------------------------------------------------

function ViewerView({ film, info, notes, now, onSeek, canWrite }: { film: Film; info: InsightFilm; notes: InsightNote[]; now: number | null; onSeek: (t: number) => void; canWrite: boolean }) {
  const { viewer } = useViewer();
  const [editing, setEditing] = useState<InsightNote | null>(null);
  const remove = useAdminMutation((id: string) => deleteInsightNote(viewer, id));
  return (
    <section aria-labelledby="my-notes" className="mt-6">
      <h2 id="my-notes" className="font-display text-2xl">Your notes ({notes.length})</h2>
      <p className="mt-1 text-sm text-muted">Only you and the filmmaker see your notes. Other viewers never do.</p>
      {info.config.questions.length > 0 && (
        <div className="mt-3 border border-line p-3 text-sm">
          <p className="font-medium">The filmmaker asks</p>
          <ul className="mt-1 list-disc pl-5">{info.config.questions.map((q) => <li key={q.id}>{q.text}{q.categoryKey ? <span className="text-muted"> ({categoryLabel(info.config.categories, q.categoryKey)})</span> : null}</li>)}</ul>
        </div>
      )}
      {canWrite && <NoteEditor key={editing?.id ?? 'new'} film={film} info={info} now={now} editing={editing} onDone={() => setEditing(null)} />}
      {!canWrite && viewer.member && <p className="mt-3 text-sm text-muted">{info.open ? 'Notes go on the current version.' : 'Feedback isn’t open right now, so notes can’t be added or changed.'}</p>}
      <ul className="mt-4 flex flex-col gap-2">
        {notes.map((n) => (
          <NoteItem key={n.id} note={n} info={info} showViewer={false} onSeek={onSeek} actions={canWrite && (
            <>
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => setEditing(n)}>Edit<span className="sr-only"> your note at {n.atSeconds !== null ? formatTimecode(n.atSeconds) : 'no time'}</span></Button>
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => { if (window.confirm('Delete this note?')) remove.run(n.id); }}>Delete<span className="sr-only"> your note</span></Button>
            </>
          )} />
        ))}
      </ul>
      <Errors errors={remove.errors} />
    </section>
  );
}

function NoteEditor({ film, info, now, editing, onDone }: { film: Film; info: InsightFilm; now: number | null; editing: InsightNote | null; onDone: () => void }) {
  const { viewer } = useViewer();
  const cfg = editing ? info.configs.find((c) => c.id === editing.configId) ?? info.config : info.config;
  const [categoryKey, setCategoryKey] = useState(editing?.categoryKey ?? cfg.categories[0]?.key ?? '');
  const [sentiment, setSentiment] = useState<Sentiment | null>(editing?.sentiment ?? null);
  const [rating, setRating] = useState<number | null>(editing?.rating ?? null);
  const [questionId, setQuestionId] = useState(editing?.questionId ?? '');
  const [body, setBody] = useState(editing?.body ?? '');
  const [at, setAt] = useState(editing ? (editing.atSeconds !== null ? formatTimecode(editing.atSeconds) : '') : now !== null ? formatTimecode(now) : '');
  const [problem, setProblem] = useState('');
  const cat = cfg.categories.find((c) => c.key === categoryKey);
  const questions = cfg.questions.filter((q) => !q.categoryKey || q.categoryKey === categoryKey);
  const save = useAdminMutation((seconds: number | null) => saveInsightNote(viewer, film.id, {
    ...(editing ? { id: editing.id } : {}), categoryKey, sentiment: sentiment!, rating: cat?.rating ? rating : null, questionId: questionId || null, body, atSeconds: seconds,
  }), () => { setBody(''); setRating(null); setSentiment(null); setQuestionId(''); onDone(); });
  const submit = () => {
    if (!sentiment) return setProblem('Say whether it works, is a concern, or is mixed.');
    const seconds = at.trim() ? parseTimecode(at) : null;
    if (at.trim() && seconds === null) return setProblem('Write the time as minutes:seconds, like 4:05.');
    setProblem('');
    save.run(seconds);
  };
  return (
    <form aria-label={editing ? 'Change your note' : 'Add a note'} className="mt-4 flex flex-col gap-3 border border-line p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
        <label className={labelClass}>Category<select value={categoryKey} onChange={(e) => { setCategoryKey(e.target.value); setQuestionId(''); }} className={inputClass}>
          {cfg.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select></label>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="note-time" className={labelClass}>At (optional)</label>
          <div className="flex gap-1">
            <input id="note-time" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} placeholder="4:05" />
            {now !== null && <Button type="button" variant="ghost" className="px-2 text-xs" onClick={() => setAt(formatTimecode(now))} aria-label={`Use the player's time, ${formatTimecode(now)}`}>Now</Button>}
          </div>
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">How did it land?</legend>
        <div className="flex flex-wrap gap-2">
          {SENTIMENTS.map((s) => (
            <label key={s} className={clsx('flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-sm', sentiment === s ? 'border-tungsten bg-tungsten-soft' : 'border-line')}>
              <input type="radio" name="sentiment" value={s} checked={sentiment === s} onChange={() => setSentiment(s)} className="sr-only" />
              <span aria-hidden>{SENTIMENT_ICON[s]}</span>{SENTIMENT_LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      {cat?.rating && (
        <fieldset>
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Rating (optional)</legend>
          <div className="flex flex-wrap gap-1">
            {[1, 2, 3, 4, 5].map((r) => <Button key={r} type="button" variant={rating === r ? 'primary' : 'ghost'} aria-pressed={rating === r} className="px-3 py-1 text-sm" onClick={() => setRating(rating === r ? null : r)}>{r}<span className="sr-only"> of 5</span></Button>)}
          </div>
        </fieldset>
      )}
      {questions.length > 0 && (
        <label className={labelClass}>Answering a question (optional)<select value={questionId} onChange={(e) => setQuestionId(e.target.value)} className={inputClass}>
          <option value="">No particular question</option>
          {questions.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}
        </select></label>
      )}
      <label className={labelClass}>Your note<textarea value={body} rows={3} maxLength={2000} onChange={(e) => setBody(e.target.value)} className={inputClass} placeholder="Specific and kind: what you noticed, and why" /></label>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      <Errors errors={save.errors} />
      <div className="flex justify-end gap-2">
        {editing && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
        <Button type="submit" disabled={save.pending}>{editing ? 'Save changes' : 'Add note'}</Button>
      </div>
    </form>
  );
}

// The filmmaker ---------------------------------------------------------------------------------------------------------

function OwnerView({ film, info, notes, allNotes, versionLabel, onSeek }: { film: Film; info: InsightFilm; notes: InsightNote[]; allNotes: InsightNote[]; versionLabel: string; onSeek: (t: number) => void }) {
  const [category, setCategory] = useState('');
  const [viewerId, setViewerId] = useState('');
  const [sentiment, setSentiment] = useState<'' | Sentiment>('');
  const [dialog, setDialog] = useState<null | 'questions' | 'version'>(null);
  const cats = allCategories(info);
  const viewers = [...new Map(notes.map((n) => [n.viewer.id, n.viewer])).values()];
  const shown = notes.filter((n) => (!category || n.categoryKey === category) && (!viewerId || n.viewer.id === viewerId) && (!sentiment || n.sentiment === sentiment));
  return (
    <section aria-labelledby="all-notes" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="all-notes" className="font-display text-2xl">Notes on {versionLabel}</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setDialog('questions')}>Edit categories and questions</Button>
          <Button type="button" variant="secondary" onClick={() => setDialog('version')}>Add a new cut</Button>
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">
        {notes.length} {notes.length === 1 ? 'note' : 'notes'} from {viewers.length} {viewers.length === 1 ? 'viewer' : 'viewers'}. Only you see everyone’s notes; each viewer sees only their own.
        {allNotes.length !== notes.length ? ` ${allNotes.length - notes.length} more on other versions.` : ''}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <label className={labelClass}>Category<select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}><option value="">All categories</option>{cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        <label className={labelClass}>Viewer<select value={viewerId} onChange={(e) => setViewerId(e.target.value)} className={inputClass}><option value="">All viewers</option>{viewers.map((v) => <option key={v.id} value={v.id}>{v.displayName}</option>)}</select></label>
        <label className={labelClass}>How it landed<select value={sentiment} onChange={(e) => setSentiment(e.target.value as '' | Sentiment)} className={inputClass}><option value="">All</option>{SENTIMENTS.map((s) => <option key={s} value={s}>{SENTIMENT_LABELS[s]}</option>)}</select></label>
      </div>
      {shown.length ? <ul className="mt-4 flex flex-col gap-2">{shown.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer onSeek={onSeek} />)}</ul>
        : <p className="mt-4 text-sm text-muted">{notes.length ? 'No notes match those filters.' : 'No notes yet. They’ll appear here, and as dots on the timeline, as viewers leave them.'}</p>}
      {dialog === 'questions' && <EditQuestionsDialog film={film} info={info} onClose={() => setDialog(null)} />}
      {dialog === 'version' && <AddVersionDialog film={film} info={info} onClose={() => setDialog(null)} />}
    </section>
  );
}

function EditQuestionsDialog({ film, info, onClose }: { film: Film; info: InsightFilm; onClose: () => void }) {
  const { viewer } = useViewer();
  const [categories, setCategories] = useState<PickedCategory[]>(info.config.categories.map((c) => ({ key: c.key, label: c.label, custom: c.custom, rating: c.rating, timecode: c.timecode })));
  const [questions, setQuestions] = useState<PickedQuestion[]>(info.config.questions.map((q) => ({ categoryKey: q.categoryKey, text: q.text })));
  const save = useAdminMutation(() => setInsightConfig(viewer, film.id, categories, questions), onClose);
  return (
    <AdminDialog title="Categories and questions" description="New notes use these. Notes already left keep the questions they answered." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <CategoryPicker categories={categories} onCategories={setCategories} questions={questions} onQuestions={setQuestions} />
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.pending}>Save</Button></div>
      </form>
    </AdminDialog>
  );
}

function AddVersionDialog({ film, info, onClose }: { film: Film; info: InsightFilm; onClose: () => void }) {
  const { viewer } = useViewer();
  const [label, setLabel] = useState(`V${info.versions.length + 1}`);
  const [url, setUrl] = useState('');
  const [minutes, setMinutes] = useState<number | null>(film.runtimeMinutes);
  const save = useAdminMutation(() => addFilmVersion(viewer, film.id, label, url, minutes), onClose);
  return (
    <AdminDialog title="Add a new cut" description="Viewers will watch the new cut. Each cut keeps its own notes, so you can compare them." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Version<input value={label} maxLength={30} onChange={(e) => setLabel(e.target.value)} className={inputClass} placeholder="V2, Picture lock" /></label>
          <label className={labelClass}>Runtime (minutes)<input type="number" min={1} max={300} value={minutes ?? ''} onChange={(e) => setMinutes(e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>
        </div>
        <label className={labelClass}>YouTube or Vimeo link<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={inputClass} /></label>
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.pending}>Add cut</Button></div>
      </form>
    </AdminDialog>
  );
}

// Moderators: a separate, logged look --------------------------------------------------------------------------------

function ModerationPanel({ film, info }: { film: Film; info: InsightFilm }) {
  const { viewer } = useViewer();
  const [notes, setNotes] = useState<InsightNote[] | null>(null);
  const open = useAdminMutation(() => moderateInsightNotes(viewer, film.id), setNotes);
  const hide = useAdminMutation(({ id, hidden }: { id: string; hidden: boolean }) => hideInsightNote(viewer, id, hidden), () => open.run(undefined));
  return (
    <section aria-labelledby="note-moderation" className="mt-8 border border-line p-4">
      <h2 id="note-moderation" className="font-display text-xl">Moderator review</h2>
      <p className="mt-1 text-sm text-muted">These notes are private between each viewer and the filmmaker. Open them only to deal with a report or a problem; each time is written to the audit log.</p>
      {!notes ? <Button type="button" variant="secondary" className="mt-3" onClick={() => open.run(undefined)} disabled={open.pending}>Open the notes for review</Button> : (
        <ul className="mt-3 flex flex-col gap-2">
          {notes.map((n) => (
            <NoteItem key={n.id} note={n} info={info} showViewer onSeek={() => {}} actions={
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => hide.run({ id: n.id, hidden: !n.hidden })}>{n.hidden ? 'Restore' : 'Hide'}<span className="sr-only"> note from {n.viewer.displayName}</span></Button>
            } />
          ))}
          {!notes.length && <li className="text-sm text-muted">No notes yet.</li>}
        </ul>
      )}
      <Errors errors={[...open.errors, ...hide.errors]} />
    </section>
  );
}
