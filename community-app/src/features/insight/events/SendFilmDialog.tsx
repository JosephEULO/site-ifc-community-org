/**
 * A member sends a film to a Rough Cuts event: a new one through the same "Share a rough cut" form (with its feedback
 * categories and questions, the dates filled from the event), or one they've already shared that way. The Super Admin
 * approves it before it joins the lineup.
 */
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { myEligibleFilms, sendFilm, type RoughCutEvent } from '@/core/roughCutEvents';
import { Button } from '@/design-system';
import { AdminDialog, Errors } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';
import { SubmitInsightDialog } from '../SubmitInsightDialog';
import { FeedbackAsked, localDay } from './parts';

export function SendFilmDialog({ event, onClose }: { event: RoughCutEvent; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const { data: mine = [], isLoading } = useQuery({ queryKey: ['rough-cut-events', 'my-films', viewer.member?.id], queryFn: () => myEligibleFilms(viewer) });
  const [mode, setMode] = useState<'new' | 'shared' | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // A film just shared through the form goes straight to the event; if that's refused, the reason shows here with it picked.
  const justShared = useRef(false);
  const send = useAdminMutation((filmId: string) => sendFilm(viewer, event.id, filmId), onClose);
  const chosen = mode ?? (mine.length ? null : 'new');

  if (chosen === 'new') {
    return (
      <SubmitInsightDialog
        forEvent={event.title}
        initialOpens={localDay(event.startsAt)}
        initialCloses={localDay(event.startsAt, 7)}
        submitLabel={t('SendFilmDialog.shareAndSend')}
        onClose={() => { if (!justShared.current) onClose(); }}
        onShared={(filmId) => { justShared.current = true; setPicked(filmId); setMode('shared'); send.run(filmId); }}
      />
    );
  }
  return (
    <AdminDialog title={t('SendFilmDialog.title', { event: event.title })} description={t('SendFilmDialog.description')} onClose={onClose}>
      <div className="mt-5 flex flex-col gap-4">
        {justShared.current && send.errors.length > 0 && <p className="text-sm text-muted">{t('SendFilmDialog.sharedNotSent')}</p>}
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">{t('SendFilmDialog.which')}</legend>
          <button type="button" onClick={() => setMode('new')} className="border border-line p-3 text-start hover:border-tungsten">
            <span className="block font-medium">{t('SendFilmDialog.newTitle')}</span>
            <span className="block text-xs text-muted">{t('SendFilmDialog.newHelp')}</span>
          </button>
          <button type="button" onClick={() => setMode('shared')} aria-pressed={chosen === 'shared'} className="border border-tungsten/60 bg-tungsten-soft/40 p-3 text-start">
            <span className="block font-medium">{t('SendFilmDialog.sharedTitle')}</span>
            <span className="block text-xs text-muted">{t('SendFilmDialog.sharedHelp')}</span>
          </button>
        </fieldset>
        {isLoading ? <p className="text-sm text-muted">{t('common:loading')}</p> : (
          <ul className="flex flex-col gap-2" aria-label={t('SendFilmDialog.yourFilms')}>
            {mine.map((f) => {
              const tooLong = Boolean(event.maxMinutes && f.runtimeMinutes && f.runtimeMinutes > event.maxMinutes);
              const needsRuntime = Boolean(event.maxMinutes && !f.runtimeMinutes);
              const blocked = tooLong || needsRuntime;
              return (
                <li key={f.id}>
                  <label className={`flex cursor-pointer items-start gap-3 border p-3 ${picked === f.id ? 'border-tungsten' : 'border-line'} ${blocked ? 'opacity-60' : ''}`}>
                    <input type="radio" name="film" className="mt-1" checked={picked === f.id} disabled={blocked} onChange={() => setPicked(f.id)} />
                    <span className="flex min-w-0 flex-col gap-2">
                      <span className="font-medium">{f.title}</span>
                      <span className="text-xs text-muted">{f.runtimeMinutes ? t('SendFilmDialog.minutes', { n: f.runtimeMinutes }) : ''}{tooLong ? ` · ${t('SendFilmDialog.tooLong', { n: event.maxMinutes })}` : ''}{needsRuntime ? t('SendFilmDialog.needsRuntime') : ''}</span>
                      <FeedbackAsked feedback={f.feedback} />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <Errors errors={send.errors} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="button" disabled={!picked || send.pending} onClick={() => picked && send.run(picked)}>{t('SendFilmDialog.send')}</Button>
        </div>
      </div>
    </AdminDialog>
  );
}
