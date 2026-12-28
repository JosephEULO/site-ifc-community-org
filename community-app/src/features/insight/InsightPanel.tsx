/**
 * Rough Cuts Insight on a film's page (Joey, 2026-11-14). Viewers watch and leave private notes at moments in the
 * film; each sees only their own. The filmmaker sees every note on the timeline and in a list they can filter, and can
 * change the questions or add a new cut. Moderators open the notes only through a separate, logged review.
 * The database enforces who reads what; this page only shows what it's given.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import {
  addFilmVersion, deleteInsightNote, formatTimecode, getInsightFilm, hideInsightNote, insightViewCounts, listInsightNotes, markInsightViewed, moderateInsightNotes, parseTimecode,
  saveInsightNote, setInsightConfig, type Film, type InsightFilm, type InsightNote, type Sentiment,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, Pill, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { shortDate } from '../collab/shared';
import { CategoryPicker, type PickedCategory, type PickedQuestion } from './CategoryPicker';
import { ScreeningPlayer, type PlayerControl } from './ScreeningPlayer';
import { InsightReport } from './InsightReport';
import { allCategories, NoteItem, SENTIMENT_ICON, SENTIMENTS } from './NoteParts';
import { reportCategories } from './report';
import { categoryLabel, Timeline, TimelineKey, type Cluster } from './Timeline';
import { categoryName, formatLabel, sentimentLabel, stageLabel } from './labels';

export function InsightPanel({ film, children }: { film: Film; children?: React.ReactNode }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const version = useSession((s) => s.storeVersion);
  const me = viewer.member?.id;
  const { data: info, isLoading } = useQuery({ queryKey: ['insight-film', film.id, me, version], queryFn: () => getInsightFilm(viewer, film.id), placeholderData: (prev) => (prev?.filmId === film.id ? prev : undefined) });
  const { data: notes } = useQuery({ queryKey: ['insight-notes', film.id, me, version], queryFn: () => listInsightNotes(viewer, film.id), enabled: Boolean(info), placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === film.id ? prev : undefined) });
  const control = useRef<PlayerControl | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [selected, setSelected] = useState<Cluster | null>(null);
  const [seekNote, setSeekNote] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const shownId = info ? (info.versions.find((v) => v.id === versionId) ?? info.versions.find((v) => v.current) ?? info.versions[info.versions.length - 1])?.id : undefined;
  // Opening a version counts you once among the people who watched it (part 2's denominator). The filmmaker never counts.
  // The Super Admin sees the filmmaker's view (every note, who opened each version, questions and versions), read only
  // for notes (the owner, Dec 13, 2026). View as drops it (isSuperAdmin). They aren't counted as a viewer either.
  const manages = Boolean(info?.isOwner) || isSuperAdmin(viewer);
  useEffect(() => { if (info && !manages && me && shownId) void markInsightViewed(viewer, film.id, shownId); }, [manages, me, shownId, film.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: opened } = useQuery({ queryKey: ['insight-views', film.id, me, version], queryFn: () => insightViewCounts(viewer, film.id), enabled: manages });
  if (isLoading) return <Skeleton className="h-80" />;
  if (!info) return null;
  const current = info.versions.find((v) => v.current) ?? info.versions[info.versions.length - 1]!;
  const shown = info.versions.find((v) => v.id === versionId) ?? current;
  const runtime = shown.runtimeSeconds ?? Math.max(60, ...(notes ?? []).map((n) => (n.atSeconds ?? 0) + 30));
  const versionNotes = (notes ?? []).filter((n) => n.versionId === shown.id);
  const categories = allCategories(info);
  const seek = (to: number) => {
    const moved = control.current?.seek(to) ?? false;
    setNow(to);
    setSeekNote(moved ? null : t('InsightPanel.cantSeek', { time: formatTimecode(to) }));
  };
  return (
    <div>
      <ScreeningPlayer key={shown.id} url={shown.videoUrl} title={film.title} onTime={setNow} control={control} />
      <div className="px-6 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="tungsten">Rough Cuts Insight</Pill>{/* i18n-ignore: a name, kept in English */}
          {info.versions.length > 1 ? (
            <label className="flex items-center gap-2 text-sm">{t('InsightPanel.version')}
              <select value={shown.id} onChange={(e) => { setVersionId(e.target.value); setSelected(null); }} className="border border-line bg-surface-2 px-2 py-1 text-sm">
                {info.versions.map((v) => <option key={v.id} value={v.id}>{v.current ? t('InsightPanel.currentVersion', { label: v.label }) : v.label}</option>)}
              </select>
            </label>
          ) : <Pill>{shown.label}</Pill>}
          {[info.stage && stageLabel(info.stage), info.format && formatLabel(info.format), info.genre].filter(Boolean).map((x) => <Pill key={x}>{x}</Pill>)}
          <span className="text-xs text-muted">{info.open ? (info.closesAt ? t('InsightPanel.openUntil', { date: shortDate(info.closesAt) }) : t('InsightPanel.open')) : info.opensAt && Date.parse(info.opensAt) > Date.now() ? t('InsightPanel.opens', { date: shortDate(info.opensAt) }) : info.isOwner ? t('InsightPanel.closedOwner') : t('InsightPanel.closed')}</span>
        </div>
        <Timeline notes={versionNotes} runtime={runtime} categories={categories} selected={selected} now={now}
          onSelect={(c) => { setSelected(c); seek(c.start); }} />
        <TimelineKey categories={info.config.categories} />
        <p role="status" className="mt-1 min-h-4 text-xs text-muted">{seekNote}</p>
        {children}
        {info.director && <p className="mt-2 text-sm text-muted">{t('InsightPanel.directedBy', { name: info.director })}</p>}
        {info.statement && <p className="mt-3 whitespace-pre-line border-s-2 border-tungsten ps-3 text-sm">{info.statement}</p>}
        {selected && <ClusterNotes cluster={selected} info={info} owner={manages} onSeek={seek} onClose={() => setSelected(null)} />}
        {manages
          ? <OwnerView film={film} info={info} notes={versionNotes} allNotes={notes ?? []} versionLabel={shown.label} runtime={runtime} opened={opened?.[shown.id] ?? null} onSeek={seek} />
          : <ViewerView film={film} info={info} notes={versionNotes} now={now} onSeek={seek} canWrite={Boolean(me) && info.open && shown.current} />}
        {canModerate(viewer) && !info.isOwner && <ModerationPanel film={film} info={info} />}
      </div>
    </div>
  );
}


function ClusterNotes({ cluster, info, owner, onSeek, onClose }: { cluster: Cluster; info: InsightFilm; owner: boolean; onSeek: (t: number) => void; onClose: () => void }) {
  const { t } = useT('insight');
  return (
    <section aria-label={t('ClusterNotes.label', { time: formatTimecode(cluster.start) })} className="mt-4 border border-tungsten/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-semibold">{cluster.end !== cluster.start ? t('ClusterNotes.atRange', { from: formatTimecode(cluster.start), to: formatTimecode(cluster.end) }) : t('NoteItem.at', { time: formatTimecode(cluster.start) })}</h3>
        <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={onClose}>{t('common:close')}</Button>
      </div>
      <ul className="mt-2 flex flex-col gap-2">{cluster.notes.map((n) => <NoteItem key={n.id} note={n} info={info} showViewer={owner} onSeek={onSeek} />)}</ul>
    </section>
  );
}

// Viewers -------------------------------------------------------------------------------------------------------------

function ViewerView({ film, info, notes, now, onSeek, canWrite }: { film: Film; info: InsightFilm; notes: InsightNote[]; now: number | null; onSeek: (t: number) => void; canWrite: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [editing, setEditing] = useState<InsightNote | null>(null);
  const remove = useAdminMutation((id: string) => deleteInsightNote(viewer, id));
  return (
    <section aria-labelledby="my-notes" className="mt-6">
      <h2 id="my-notes" className="font-display text-2xl">{t('ViewerView.heading', { n: notes.length })}</h2>
      <p className="mt-1 text-sm text-muted">{t('ViewerView.private')}</p>
      {info.config.questions.length > 0 && (
        <div className="mt-3 border border-line p-3 text-sm">
          <p className="font-medium">{t('ViewerView.filmmakerAsks')}</p>
          <ul className="mt-1 list-disc ps-5">{info.config.questions.map((q) => <li key={q.id}>{q.text}{q.categoryKey ? <span className="text-muted"> ({categoryLabel(info.config.categories, q.categoryKey)})</span> : null}</li>)}</ul>
        </div>
      )}
      {canWrite && <NoteEditor key={editing?.id ?? 'new'} film={film} info={info} now={now} editing={editing} onDone={() => setEditing(null)} />}
      {!canWrite && viewer.member && <p className="mt-3 text-sm text-muted">{info.open ? t('ViewerView.currentOnly') : t('ViewerView.notOpen')}</p>}
      <ul className="mt-4 flex flex-col gap-2">
        {notes.map((n) => (
          <NoteItem key={n.id} note={n} info={info} showViewer={false} onSeek={onSeek} actions={canWrite && (
            <>
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => setEditing(n)}>{t('common:edit')}<span className="sr-only"> {t('ViewerView.editSr', { time: n.atSeconds !== null ? formatTimecode(n.atSeconds) : t('ViewerView.noTime') })}</span></Button>
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => { if (window.confirm(t('ViewerView.confirmDelete'))) remove.run(n.id); }}>{t('common:delete')}<span className="sr-only"> {t('ViewerView.deleteSr')}</span></Button>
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
  const { t } = useT('insight');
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
    if (!sentiment) return setProblem(t('NoteEditor.needSentiment'));
    const seconds = at.trim() ? parseTimecode(at) : null;
    if (at.trim() && seconds === null) return setProblem(t('NoteEditor.badTime'));
    setProblem('');
    save.run(seconds);
  };
  return (
    <form aria-label={editing ? t('NoteEditor.changeLabel') : t('NoteEditor.addLabel')} className="mt-4 flex flex-col gap-3 border border-line p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
        <label className={labelClass}>{t('NoteEditor.category')}<select value={categoryKey} onChange={(e) => { setCategoryKey(e.target.value); setQuestionId(''); }} className={inputClass}>
          {cfg.categories.map((c) => <option key={c.key} value={c.key}>{categoryName(c)}</option>)}
        </select></label>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="note-time" className={labelClass}>{t('NoteEditor.at')}</label>
          <div className="flex gap-1">
            <input id="note-time" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} placeholder="4:05" />
            {now !== null && <Button type="button" variant="ghost" className="px-2 text-xs" onClick={() => setAt(formatTimecode(now))} aria-label={t('NoteEditor.useNow', { time: formatTimecode(now) })}>{t('NoteEditor.now')}</Button>}
          </div>
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('NoteEditor.howLanded')}</legend>
        <div className="flex flex-wrap gap-2">
          {SENTIMENTS.map((s) => (
            <label key={s} className={clsx('flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-sm', sentiment === s ? 'border-tungsten bg-tungsten-soft' : 'border-line')}>
              <input type="radio" name="sentiment" value={s} checked={sentiment === s} onChange={() => setSentiment(s)} className="sr-only" />
              <span aria-hidden>{SENTIMENT_ICON[s]}</span>{sentimentLabel(s)}
            </label>
          ))}
        </div>
      </fieldset>
      {cat?.rating && (
        <fieldset>
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('NoteEditor.rating')}</legend>
          <div className="flex flex-wrap gap-1">
            {[1, 2, 3, 4, 5].map((r) => <Button key={r} type="button" variant={rating === r ? 'primary' : 'ghost'} aria-pressed={rating === r} className="px-3 py-1 text-sm" onClick={() => setRating(rating === r ? null : r)}>{r}<span className="sr-only"> {t('NoteEditor.of5')}</span></Button>)}
          </div>
        </fieldset>
      )}
      {questions.length > 0 && (
        <label className={labelClass}>{t('NoteEditor.answering')}<select value={questionId} onChange={(e) => setQuestionId(e.target.value)} className={inputClass}>
          <option value="">{t('NoteEditor.noQuestion')}</option>
          {questions.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}
        </select></label>
      )}
      <label className={labelClass}>{t('NoteEditor.note')}<textarea value={body} rows={3} maxLength={2000} onChange={(e) => setBody(e.target.value)} className={inputClass} placeholder={t('NoteEditor.notePlaceholder')} /></label>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      <Errors errors={save.errors} />
      <div className="flex flex-wrap justify-end gap-2">
        {editing && <Button type="button" variant="ghost" onClick={onDone}>{t('common:cancel')}</Button>}
        <Button type="submit" disabled={save.pending}>{editing ? t('NoteEditor.saveChanges') : t('NoteEditor.addNote')}</Button>
      </div>
    </form>
  );
}

// The filmmaker ---------------------------------------------------------------------------------------------------------

function OwnerView({ film, info, notes, allNotes, versionLabel, runtime, opened, onSeek }: {
  film: Film; info: InsightFilm; notes: InsightNote[]; allNotes: InsightNote[]; versionLabel: string; runtime: number; opened: number | null; onSeek: (t: number) => void;
}) {
  const { t } = useT('insight');
  const [dialog, setDialog] = useState<null | 'questions' | 'version'>(null);
  const categories = reportCategories(info.config.categories, allCategories(info), notes);
  const viewers = new Set(notes.map((n) => n.viewer.id)).size;
  return (
    <section aria-labelledby="all-notes" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="all-notes" className="font-display text-2xl">{t('OwnerView.heading', { version: versionLabel })}</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setDialog('questions')}>{t('OwnerView.editQuestions')}</Button>
          <Button type="button" variant="secondary" onClick={() => setDialog('version')}>{t('OwnerView.addCut')}</Button>
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">
        {opened !== null
          ? t('OwnerView.countsOpened', { notes: t('Count.notes', { count: notes.length }), viewers: t('Count.viewers', { count: viewers }), people: t('Count.people', { count: opened }) })
          : t('OwnerView.counts', { notes: t('Count.notes', { count: notes.length }), viewers: t('Count.viewers', { count: viewers }) })}
        {allNotes.length !== notes.length ? ` ${t('OwnerView.otherVersions', { count: allNotes.length - notes.length })}` : ''}
      </p>
      <InsightReport info={info} notes={notes} categories={categories} runtime={runtime} opened={opened} versionLabel={versionLabel} onSeek={onSeek} />
      {dialog === 'questions' && <EditQuestionsDialog film={film} info={info} onClose={() => setDialog(null)} />}
      {dialog === 'version' && <AddVersionDialog film={film} info={info} onClose={() => setDialog(null)} />}
    </section>
  );
}

function EditQuestionsDialog({ film, info, onClose }: { film: Film; info: InsightFilm; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [categories, setCategories] = useState<PickedCategory[]>(info.config.categories.map((c) => ({ key: c.key, label: c.label, custom: c.custom, rating: c.rating, timecode: c.timecode })));
  const [questions, setQuestions] = useState<PickedQuestion[]>(info.config.questions.map((q) => ({ categoryKey: q.categoryKey, text: q.text })));
  const save = useAdminMutation(() => setInsightConfig(viewer, film.id, categories, questions), onClose);
  return (
    <AdminDialog title={t('EditQuestionsDialog.title')} description={t('EditQuestionsDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <CategoryPicker categories={categories} onCategories={setCategories} questions={questions} onQuestions={setQuestions} />
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{t('common:save')}</Button></div>
      </form>
    </AdminDialog>
  );
}

function AddVersionDialog({ film, info, onClose }: { film: Film; info: InsightFilm; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [label, setLabel] = useState(`V${info.versions.length + 1}`);
  const [url, setUrl] = useState('');
  const [minutes, setMinutes] = useState<number | null>(film.runtimeMinutes);
  const save = useAdminMutation(() => addFilmVersion(viewer, film.id, label, url, minutes), onClose);
  return (
    <AdminDialog title={t('AddVersionDialog.title')} description={t('AddVersionDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t('SubmitInsightDialog.version')}<input value={label} maxLength={30} onChange={(e) => setLabel(e.target.value)} className={inputClass} placeholder={t('AddVersionDialog.versionPlaceholder')} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.runtime')}<input type="number" min={1} max={300} value={minutes ?? ''} onChange={(e) => setMinutes(e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>
        </div>
        <label className={labelClass}>{t('SubmitInsightDialog.link')}<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={inputClass} /></label>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{t('AddVersionDialog.submit')}</Button></div>
      </form>
    </AdminDialog>
  );
}

// Moderators: a separate, logged look --------------------------------------------------------------------------------

function ModerationPanel({ film, info }: { film: Film; info: InsightFilm }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [notes, setNotes] = useState<InsightNote[] | null>(null);
  const open = useAdminMutation(() => moderateInsightNotes(viewer, film.id), setNotes);
  const hide = useAdminMutation(({ id, hidden }: { id: string; hidden: boolean }) => hideInsightNote(viewer, id, hidden), () => open.run(undefined));
  return (
    <section aria-labelledby="note-moderation" className="mt-8 border border-line p-4">
      <h2 id="note-moderation" className="font-display text-xl">{t('ModerationPanel.heading')}</h2>
      <p className="mt-1 text-sm text-muted">{t('ModerationPanel.help')}</p>
      {!notes ? <Button type="button" variant="secondary" className="mt-3" onClick={() => open.run(undefined)} disabled={open.pending}>{t('ModerationPanel.open')}</Button> : (
        <ul className="mt-3 flex flex-col gap-2">
          {notes.map((n) => (
            <NoteItem key={n.id} note={n} info={info} showViewer onSeek={() => {}} actions={
              <Button type="button" variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => hide.run({ id: n.id, hidden: !n.hidden })}>{n.hidden ? t('ModerationPanel.restore') : t('ModerationPanel.hide')}<span className="sr-only"> {t('ModerationPanel.noteFrom', { name: n.viewer.displayName })}</span></Button>
            } />
          ))}
          {!notes.length && <li className="text-sm text-muted">{t('ModerationPanel.none')}</li>}
        </ul>
      )}
      <Errors errors={[...open.errors, ...hide.errors]} />
    </section>
  );
}
