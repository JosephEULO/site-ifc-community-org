/** Sharing a Rough Cut with Insight: the film (title, logline, synopsis), the version, the window, and what viewers are asked about. */
import { useState } from 'react';
import { AUDIENCE_LABELS, FILM_FORMATS, FILM_STAGES, FILM_SYNOPSIS, submitInsightFilm, type FilmAudience, type NewInsightFilm } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { CategoryPicker } from './CategoryPicker';
import { LoglineSynopsis } from './LoglineSynopsis';
import { formatLabel, stageLabel } from './labels';

const legend = 'px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
/** A date input's value ("2026-11-20") as the start of that day in the member's own time zone. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : null);

/**
 * Rough Cuts Events reuse this form as it is (Joey, 2026-11-28: "Use the rough cut signup flow from before...with the
 * feedback"): `forEvent` names the event, `initialOpens` / `initialCloses` fill the feedback dates from it, and `submitLabel`
 * says the film goes to the event. Everything else is the same form.
 */
export function SubmitInsightDialog({ onClose, onShared, forEvent, initialOpens = '', initialCloses = '', submitLabel }: {
  onClose: () => void; onShared?: (id: string) => void; forEvent?: string; initialOpens?: string; initialCloses?: string; submitLabel?: string;
}) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [input, setInput] = useState<NewInsightFilm>({
    title: '', logline: '', synopsis: '', videoUrl: '', runtimeMinutes: null, credits: '', audience: 'members', consentRights: false, consentPeople: false,
    genre: '', format: 'Short', stage: 'Rough cut', director: viewer.member?.displayName ?? '', statement: '', versionLabel: 'V1', opensAt: null, closesAt: null,
    categories: [{ key: 'story', rating: false }, { key: 'pacing', rating: true }, { key: 'performances', rating: false }], questions: [],
  });
  const [opens, setOpens] = useState(initialOpens);
  const [closes, setCloses] = useState(initialCloses);
  const set = <K extends keyof NewInsightFilm>(k: K, v: NewInsightFilm[K]) => setInput((i) => ({ ...i, [k]: v }));
  const send = useAdminMutation(() => submitInsightFilm(viewer, { ...input, opensAt: dayStart(opens), closesAt: dayStart(closes) }), (id) => { onShared?.(id); onClose(); });
  return (
    <AdminDialog title={forEvent ? t('SubmitInsightDialog.titleForEvent', { event: forEvent }) : t('SubmitInsightDialog.title')} description={t('SubmitInsightDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>{t('SubmitInsightDialog.filmTitle')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        {FILM_SYNOPSIS
          ? <LoglineSynopsis logline={input.logline} synopsis={input.synopsis ?? ''} onLogline={(v) => set('logline', v)} onSynopsis={(v) => set('synopsis', v)} />
          : <label className={labelClass}>{t('SubmitInsightDialog.synopsis')}<textarea value={input.logline} rows={2} maxLength={300} onChange={(e) => set('logline', e.target.value)} className={inputClass} /></label>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t('SubmitInsightDialog.genre')}<input value={input.genre} maxLength={40} onChange={(e) => set('genre', e.target.value)} className={inputClass} placeholder={t('SubmitInsightDialog.genrePlaceholder')} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.director')}<input value={input.director} maxLength={100} onChange={(e) => set('director', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.format')}<select value={input.format} onChange={(e) => set('format', e.target.value)} className={inputClass}>{FILM_FORMATS.map((f) => <option key={f} value={f}>{formatLabel(f)}</option>)}</select></label>
          <label className={labelClass}>{t('SubmitInsightDialog.stage')}<select value={input.stage} onChange={(e) => set('stage', e.target.value)} className={inputClass}>{FILM_STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></label>
        </div>
        <fieldset className="grid gap-3 border border-line p-3 sm:grid-cols-3">
          <legend className={legend}>{t('SubmitInsightDialog.thisCut')}</legend>
          <label className={`${labelClass} sm:col-span-3`}>{t('SubmitInsightDialog.link')}<input type="url" value={input.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} className={inputClass} placeholder={/* i18n-ignore */ 'https://vimeo.com/…'} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.version')}<input value={input.versionLabel} maxLength={30} onChange={(e) => set('versionLabel', e.target.value)} className={inputClass} placeholder="V1" /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.runtime')}<input type="number" min={1} max={300} value={input.runtimeMinutes ?? ''} onChange={(e) => set('runtimeMinutes', e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.audience')}<select value={input.audience} onChange={(e) => set('audience', e.target.value as FilmAudience)} className={inputClass}>{(Object.keys(AUDIENCE_LABELS) as FilmAudience[]).map((a) => <option key={a} value={a}>{t(`Audience.${a}`)}</option>)}</select></label>
        </fieldset>
        <fieldset className="grid gap-3 border border-line p-3 sm:grid-cols-2">
          <legend className={legend}>{t('SubmitInsightDialog.window')}</legend>
          <label className={labelClass}>{t('SubmitInsightDialog.opens')}<input type="date" value={opens} onChange={(e) => setOpens(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('SubmitInsightDialog.closes')}<input type="date" value={closes} onChange={(e) => setCloses(e.target.value)} className={inputClass} /></label>
          <p className="text-xs text-muted sm:col-span-2">{t('SubmitInsightDialog.windowHelp')}</p>
        </fieldset>
        <CategoryPicker categories={input.categories} onCategories={(c) => set('categories', c)} questions={input.questions} onQuestions={(q) => set('questions', q)} />
        <label className={labelClass}>{t('SubmitInsightDialog.statement')}<textarea value={input.statement} rows={3} maxLength={1500} onChange={(e) => set('statement', e.target.value)} className={inputClass} placeholder={t('SubmitInsightDialog.statementPlaceholder')} /></label>
        <label className={labelClass}>{t('SubmitInsightDialog.credits')}<textarea value={input.credits} rows={2} maxLength={1500} onChange={(e) => set('credits', e.target.value)} className={inputClass} /></label>
        <fieldset className="flex flex-col gap-2 border border-line p-3 text-sm">
          <legend className={legend}>{t('SubmitInsightDialog.beforeShare')}</legend>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentRights} onChange={(e) => set('consentRights', e.target.checked)} />{t('SubmitInsightDialog.consentRights')}</label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentPeople} onChange={(e) => set('consentPeople', e.target.checked)} />{t('SubmitInsightDialog.consentPeople')}</label>
        </fieldset>
        <Errors errors={send.errors} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={send.pending}>{submitLabel ?? t('SubmitInsightDialog.submit')}</Button></div>
      </form>
    </AdminDialog>
  );
}
