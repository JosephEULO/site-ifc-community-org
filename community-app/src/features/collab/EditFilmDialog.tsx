import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FILM_SYNOPSIS, getInsightFilm, updateFilm, type Film, type FilmEdit } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { useT } from '@/core/i18n';
import { LoglineSynopsis } from '../insight/LoglineSynopsis';
import { detailsInputOf, pickDetails } from '@/core/collab/filmDetails';
import { FilmDetailsFields, filmDetailsOn } from './FilmDetails';

/**
 * Edit a film's words (Joey, 2026-11-14): its filmmaker, community moderators and the Super Admin. The server checks
 * who is asking and notes a staff edit in the Audit log. The video link changes through versions, not here.
 */
export function EditFilmDialog({ film, onClose }: { film: Film; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const { data: insight, isLoading } = useQuery({ queryKey: ['insight-film', film.id, viewer.member?.id, 'edit'], queryFn: () => getInsightFilm(viewer, film.id), enabled: Boolean(film.insight) });
  if (film.insight && isLoading) return <AdminDialog title={t('EditFilmDialog.title')} description={t('common:loading')} onClose={onClose}><Skeleton className="mt-5 h-60" /></AdminDialog>;
  const start: FilmEdit = {
    title: film.title, logline: film.logline, ...(FILM_SYNOPSIS && film.kind === 'rough_cut' ? { synopsis: film.synopsis ?? '' } : {}), runtimeMinutes: film.runtimeMinutes, credits: film.credits, feedbackWanted: film.feedbackWanted,
    ...(film.insight && insight ? { genre: insight.genre, format: insight.format, stage: insight.stage, director: insight.director, statement: insight.statement } : {}),
    // screening_film_details (Joey, 2026-11-28): a Screening Room film's details, while the switch is on.
    ...(filmDetailsOn(film.kind) ? detailsInputOf(film) : {}),
  };
  return <Form film={film} start={start} onClose={onClose} staff={film.owner.id !== viewer.member?.id} />;
}

function Form({ film, start, staff, onClose }: { film: Film; start: FilmEdit; staff: boolean; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const [input, setInput] = useState<FilmEdit>(start);
  const set = <K extends keyof FilmEdit>(k: K, v: FilmEdit[K]) => setInput((i) => ({ ...i, [k]: v }));
  const send = useAdminMutation(() => updateFilm(viewer, film.id, input), onClose);
  const insight = Boolean(film.insight);
  const withDetails = filmDetailsOn(film.kind);
  const [busy, setBusy] = useState(false);
  const runtimeLabel = (detailed: boolean) => (detailed ? t('FilmDetails.runtimeMinutes') : t('SubmitFilmDialog.runtime'));
  const runtimeField = <label className={labelClass}>{runtimeLabel(withDetails)}<input type="number" min={1} max={300} value={input.runtimeMinutes ?? ''} onChange={(e) => set('runtimeMinutes', e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>;
  return (
    <AdminDialog
      title={t('EditFilmDialog.title')}
      description={staff ? t('EditFilmDialog.staff', { name: film.owner.displayName }) : t('EditFilmDialog.owner')}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>{t('JobForm.title')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        {FILM_SYNOPSIS && film.kind === 'rough_cut'
          ? <LoglineSynopsis logline={input.logline} synopsis={input.synopsis ?? ''} onLogline={(v) => set('logline', v)} onSynopsis={(v) => set('synopsis', v)} />
          : <label className={labelClass}>{t('SubmitFilmDialog.logline')}<textarea value={input.logline} rows={2} maxLength={300} onChange={(e) => set('logline', e.target.value)} className={inputClass} /></label>}
        {withDetails
          ? <FilmDetailsFields value={pickDetails(input)} title={input.title} runtime={runtimeField} members={(film.details?.people ?? []).flatMap((p) => (p.member ? [p.member] : []))} onChange={(d) => setInput((i) => ({ ...i, ...d }))} onBusy={setBusy} />
          : runtimeField}
        {insight && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelClass}>{t('EditFilmDialog.genre')}<input value={input.genre ?? ''} maxLength={40} onChange={(e) => set('genre', e.target.value)} className={inputClass} /></label>
              <label className={labelClass}>{t('EditFilmDialog.format')}<input value={input.format ?? ''} maxLength={40} onChange={(e) => set('format', e.target.value)} className={inputClass} /></label>
              <label className={labelClass}>{t('EditFilmDialog.stage')}<input value={input.stage ?? ''} maxLength={40} onChange={(e) => set('stage', e.target.value)} className={inputClass} /></label>
            </div>
            <label className={labelClass}>{t('EditFilmDialog.director')}<input value={input.director ?? ''} maxLength={100} onChange={(e) => set('director', e.target.value)} className={inputClass} /></label>
            <label className={labelClass}>{t('EditFilmDialog.statement')}<textarea value={input.statement ?? ''} rows={3} maxLength={1500} onChange={(e) => set('statement', e.target.value)} className={inputClass} /></label>
          </>
        )}
        <label className={labelClass}>{withDetails ? t('FilmDetails.otherCredits') : t('SubmitFilmDialog.credits')}<textarea value={input.credits} rows={3} maxLength={1500} onChange={(e) => set('credits', e.target.value)} className={inputClass} /></label>
        {film.kind === 'rough_cut' && !insight && <label className={labelClass}>{t('SubmitFilmDialog.notesWanted')}<input value={input.feedbackWanted} maxLength={500} onChange={(e) => set('feedbackWanted', e.target.value)} className={inputClass} /></label>}
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={send.pending || busy}>{t('EditFilmDialog.save')}</Button></div>
      </form>
    </AdminDialog>
  );
}
