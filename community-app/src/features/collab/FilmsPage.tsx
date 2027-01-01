import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  addFeedback, AUDIENCE_LABELS, COLLAB_IS_DEMO, formatTimecode, getFilm, giveAward, hideFeedback, listFeedback, listFilms, parseTimecode,
  postingAccess, removeAward, reviewFilm, submitFilm, voteForFilm, withdrawFilm, type Film, type FilmAudience, type FilmDetailsInput, type FilmKind, type NewFilm,
} from '@/core/collab';
import { matchesFilters, NO_FILTERS, type FilmFilters } from '@/core/collab/filmDetails';
import { FilmAdvisory, FilmCardPoster, FilmCredits, FilmDetailsFields, filmDetailsOn, FilmFacts, FilmFilterBar, FilmLaurels, FilmPoster, FilmTrailer } from './FilmDetails';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton, TextArrow } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { FilmPlayer, filmStill, MemberChip, Poster, shortDate } from './shared';
import { InsightPanel } from '../insight/InsightPanel';
import { SubmitInsightDialog } from '../insight/SubmitInsightDialog';
import { EditFilmDialog } from './EditFilmDialog';
import { RoughCutEventsSection } from '../insight/events/RoughCutEventsSection';
import { useCollabLabels } from './labels';
import { useT } from '@/core/i18n';

/** Each kind's path; its words are under Films.<kind> in the collab files (title, intro, empty, missing). */
const COPY: Record<FilmKind, { path: string }> = {
  rough_cut: { path: '/rough-cuts' },
  screening: { path: '/screening' },
};

/** `linked`: when the same page also has a labelled button to the film (a Rough Cuts event's lineup), the card stays
 *  clickable but leaves the keyboard and screen readers to that button, so the film isn't announced twice. */
export function FilmCard({ film: f, linked = false }: { film: Film; linked?: boolean }) {
  const { t } = useT('collab');
  const copy = COPY[f.kind];
  return (
    <Link to={`${copy.path}/${f.id}`} {...(linked ? { tabIndex: -1, 'aria-hidden': true } : {})} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      {f.details?.poster
        ? <FilmCardPoster path={f.details.poster.url ?? f.details.poster.path} alt={t('FilmDetails.posterAlt', { title: f.title })} />
        : <Poster still={filmStill(f.videoUrl, f.title)} icon={f.kind === 'rough_cut' ? 'roughcuts' : 'screening'} className="h-36" />}
      <div className="p-4">
        <div className="flex flex-wrap gap-1.5">{f.insight && <Pill tone="tungsten">{t('FilmCard.insight')}</Pill>}{f.status !== 'listed' && <Pill>{t(`FilmStatus.${f.status}`)}</Pill>}{f.awards.map((a) => <Pill key={a.id} tone="tungsten">{a.title}</Pill>)}</div>
        <p className="mt-1 font-medium">{f.title}</p>
        <p dir="auto" className="mt-1 line-clamp-2 text-sm text-muted">{f.logline}</p>
        {f.details && <FilmFacts film={{ ...f, runtimeMinutes: null }} compact className="mt-2" />}
        <p className="mt-2 text-xs text-muted">{f.owner.displayName}{f.runtimeMinutes ? ` · ${t('FilmCard.minutes', { n: f.runtimeMinutes })}` : ''}{f.kind === 'screening' ? ` · ${t('FilmCard.votes', { count: f.votes })}` : ''}</p>
      </div>
    </Link>
  );
}

export function SubmitFilmDialog({ kind, challengeId = null, onClose }: { kind: FilmKind; challengeId?: string | null; onClose: () => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const [input, setInput] = useState<NewFilm>({ kind, title: '', logline: '', videoUrl: '', runtimeMinutes: null, credits: '', feedbackWanted: '', audience: 'members', challengeId, consentRights: false, consentPeople: false });
  const set = <K extends keyof NewFilm>(k: K, v: NewFilm[K]) => setInput((i) => ({ ...i, [k]: v }));
  // screening_film_details (Joey, 2026-11-28): the optional details, sent only while the switch is on.
  const withDetails = !challengeId && filmDetailsOn(kind);
  const [details, setDetails] = useState<FilmDetailsInput>({ synopsis: '', posterPath: null, genre: '', format: '', releaseYear: null, people: [], laurels: [], trailerUrl: '', language: '', subtitles: '', contentAdvisory: '' });
  const [busy, setBusy] = useState(false);
  const send = useAdminMutation(() => submitFilm(viewer, withDetails ? { ...input, ...details } : input), onClose);
  const rough = kind === 'rough_cut';
  const runtimeLabel = (detailed: boolean) => (detailed ? t('FilmDetails.runtimeMinutes') : t('SubmitFilmDialog.runtime'));
  const runtimeField = <label className={labelClass}>{runtimeLabel(withDetails)}<input type="number" min={1} max={300} value={input.runtimeMinutes ?? ''} onChange={(e) => set('runtimeMinutes', e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>;
  return (
    <AdminDialog
      title={challengeId ? t('SubmitFilmDialog.titleChallenge') : rough ? t('SubmitFilmDialog.titleRough') : t('SubmitFilmDialog.titleScreening')}
      description={rough ? t('SubmitFilmDialog.descriptionRough') : t('SubmitFilmDialog.descriptionScreening')}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>{t('JobForm.title')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>{t('SubmitFilmDialog.logline')}<textarea value={input.logline} rows={2} maxLength={300} onChange={(e) => set('logline', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>{t('SubmitFilmDialog.link')}<input type="url" value={input.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} className={inputClass} placeholder="https://vimeo.com/…" /* i18n-ignore: a web address */ /></label>
        {!withDetails && <div className="grid gap-3 sm:grid-cols-2">
          {runtimeField}
          {rough && (
            <label className={labelClass}>{t('SubmitFilmDialog.audience')}<select value={input.audience} onChange={(e) => set('audience', e.target.value as FilmAudience)} className={inputClass}>{(Object.keys(AUDIENCE_LABELS) as FilmAudience[]).map((a) => <option key={a} value={a}>{L.audience(a)}</option>)}</select></label>
          )}
        </div>}
        {withDetails && <FilmDetailsFields value={details} title={input.title} runtime={runtimeField} onChange={setDetails} onBusy={setBusy} />}
        <label className={labelClass}>{withDetails ? t('FilmDetails.otherCredits') : t('SubmitFilmDialog.credits')}<textarea value={input.credits} rows={2} maxLength={1500} onChange={(e) => set('credits', e.target.value)} className={inputClass} /></label>
        {rough && <label className={labelClass}>{t('SubmitFilmDialog.notesWanted')}<input value={input.feedbackWanted} maxLength={500} onChange={(e) => set('feedbackWanted', e.target.value)} className={inputClass} placeholder={t('SubmitFilmDialog.notesPlaceholder')} /></label>}
        <fieldset className="flex flex-col gap-2 border border-line p-3 text-sm">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('SubmitFilmDialog.beforeShare')}</legend>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentRights} onChange={(e) => set('consentRights', e.target.checked)} />{t('SubmitFilmDialog.consentRights')}</label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentPeople} onChange={(e) => set('consentPeople', e.target.checked)} />{t('SubmitFilmDialog.consentPeople')}</label>
        </fieldset>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={send.pending || busy}>{rough ? t('SubmitFilmDialog.shareRough') : t('SubmitFilmDialog.submit')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** Rough Cuts and the Screening room (milestone 9). Same layout; the rules differ by kind. */
export function FilmsPage({ kind }: { kind: FilmKind }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['films', kind, viewer.member?.id, version], queryFn: () => listFilms(viewer, kind) });
  const [sharing, setSharing] = useState(false);
  const { t } = useT('collab');
  const access = postingAccess(viewer);
  const canShare = kind === 'rough_cut' ? access.canShareRoughCut : access.canSubmitScreening;
  const mod = canModerate(viewer);
  // For the team: films waiting to be listed, and listed ones whose filmmaker has added awards or credits since.
  const pending = (data ?? []).filter((f) => (f.status === 'pending' || f.awardsWaiting) && mod && f.owner.id !== viewer.member?.id);
  const listed = (data ?? []).filter((f) => f.status !== 'pending' || !pending.includes(f));
  // screening_film_details: genre, format, runtime and year filters on the Screening Room.
  const filtering = filmDetailsOn(kind) && listed.length > 1;
  const [filters, setFilters] = useState<FilmFilters>(NO_FILTERS);
  const rest = filtering ? listed.filter((f) => matchesFilters(f, filters)) : listed;
  return (
    <div>
      <PageHeader eyebrow={t('FilmsPage.eyebrow')} title={t(`Films.${kind}.title`)} actions={<div className="flex flex-wrap items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>{t('FilmsPage.sample')}</MockBadge>}{canShare && <Button type="button" onClick={() => setSharing(true)}>{kind === 'rough_cut' ? t('SubmitFilmDialog.titleRough') : t('FilmsPage.submit')}</Button>}</div>}>
        {t(`Films.${kind}.intro`)}{kind === 'rough_cut' && !access.canShareRoughCut && viewer.member ? ` ${t('FilmsPage.tier')}` : ''}
      </PageHeader>
      {kind === 'rough_cut' && <RoughCutEventsSection />}
      {pending.length > 0 && (
        <section aria-labelledby="review-title" className="mb-8">
          <h2 id="review-title" className="font-display text-2xl">{t('FilmsPage.waiting', { n: pending.length })}</h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{pending.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>
        </section>
      )}
      {filtering && <FilmFilterBar films={listed} value={filters} onChange={setFilters} />}
      {isLoading ? <Skeleton className="h-40" /> : !rest.length ? (listed.length ? <EmptyState level="h2" title={t('FilmDetails.noMatch')} /> : <EmptyState level="h2" title={t(`Films.${kind}.empty`)}>{canShare ? t('FilmsPage.beFirst') : ''}</EmptyState>) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rest.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>
      )}
      {sharing && (kind === 'rough_cut' ? <SubmitInsightDialog onClose={() => setSharing(false)} /> : <SubmitFilmDialog kind={kind} onClose={() => setSharing(false)} />)}
    </div>
  );
}

function ReviewPanel({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const [note, setNote] = useState(film.reviewNote ?? '');
  const review = useAdminMutation((decision: 'listed' | 'declined') => reviewFilm(viewer, film.id, decision, note));
  return (
    <section aria-labelledby="film-review" className="mt-6 border border-line p-4">
      <h2 id="film-review" className="font-display text-xl">{t('ReviewPanel.title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('ReviewPanel.intro')}</p>
      {film.awardsWaiting && <p className="mt-3 border-s-2 border-tungsten ps-3 text-sm">{t('ReviewPanel.awardsWaiting')}</p>}
      <label className={`${labelClass} mt-3`}>{t('ReviewPanel.note')}<textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        {film.status !== 'listed' && <Button type="button" onClick={() => review.run('listed')}>{t('ReviewPanel.list')}</Button>}
        {film.awardsWaiting && <Button type="button" onClick={() => review.run('listed')}>{t('ReviewPanel.awardsRight')}</Button>}
        {film.status !== 'declined' && <Button type="button" variant="ghost" onClick={() => review.run('declined')}>{t('ReviewPanel.dontList')}</Button>}
      </div>
      <Errors errors={review.errors} />
    </section>
  );
}

function AwardsPanel({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const [title, setTitle] = useState('');
  const give = useAdminMutation(() => giveAward(viewer, film.id, title), () => setTitle(''));
  const remove = useAdminMutation((id: string) => removeAward(viewer, id));
  return (
    <section aria-labelledby="film-awards" className="mt-6 border border-line p-4">
      <h2 id="film-awards" className="font-display text-xl">{t('AwardsPanel.title')}</h2>
      {film.awards.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">{film.awards.map((a) => <li key={a.id} className="flex items-center gap-1"><Pill tone="tungsten">{a.title}</Pill><Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => remove.run(a.id)}>{t('common:remove')}{' '}<span className="sr-only">{a.title}</span></Button></li>)}</ul>
      )}
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); give.run(undefined); }}>
        <label className={`${labelClass} min-w-0 flex-1`}>{t('AwardsPanel.give')}<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder={t('AwardsPanel.placeholder')} /></label>
        <Button type="submit" variant="secondary" disabled={give.pending}>{t('AwardsPanel.giveButton')}</Button>
      </form>
      <Errors errors={[...give.errors, ...remove.errors]} />
    </section>
  );
}

function FeedbackSection({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['film-feedback', film.id, viewer.member?.id, version], queryFn: () => listFeedback(viewer, film.id) });
  const [body, setBody] = useState('');
  const [at, setAt] = useState('');
  const [timeError, setTimeError] = useState(false);
  const add = useAdminMutation(({ seconds }: { seconds: number | null }) => addFeedback(viewer, film.id, body, seconds), () => { setBody(''); setAt(''); });
  const hide = useAdminMutation(({ id, hidden }: { id: string; hidden: boolean }) => hideFeedback(viewer, id, hidden));
  const mod = canModerate(viewer);
  const submit = () => {
    const seconds = at.trim() ? parseTimecode(at) : null;
    if (at.trim() && seconds === null) return setTimeError(true);
    setTimeError(false);
    add.run({ seconds });
  };
  return (
    <section aria-labelledby="film-feedback" className="mt-8">
      <h2 id="film-feedback" className="font-display text-2xl">{film.kind === 'rough_cut' ? t('FeedbackSection.notes', { n: data?.length ?? 0 }) : t('FeedbackSection.comments', { n: data?.length ?? 0 })}</h2>
      {film.kind === 'rough_cut' && film.feedbackWanted && <p className="mt-1 text-sm text-muted">{t('FeedbackSection.lookingFor', { notes: film.feedbackWanted })}</p>}
      <ul className="mt-4 flex flex-col gap-3">
        {(data ?? []).map((f) => (
          <li key={f.id} className={`border border-line p-4 ${f.hidden ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <MemberChip member={f.author} note={shortDate(f.createdAt)} />
              <div className="flex items-center gap-2">
                {f.atSeconds !== null && <Pill tone="tungsten">{t('FeedbackSection.at', { time: formatTimecode(f.atSeconds) })}</Pill>}
                {f.hidden && <Pill>{t('FeedbackSection.hidden')}</Pill>}
                {mod && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => hide.run({ id: f.id, hidden: !f.hidden })}>{f.hidden ? t('FeedbackSection.restore') : t('FeedbackSection.hide')}{' '}<span className="sr-only">{t('FeedbackSection.noteFrom', { name: f.author.displayName })}</span></Button>}
              </div>
            </div>
            <p className="mt-2 whitespace-pre-line text-sm">{f.body}</p>
          </li>
        ))}
      </ul>
      {film.status === 'listed' && viewer.member && (
        <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className={labelClass}>{film.kind === 'rough_cut' ? t('FeedbackSection.yourNote') : t('FeedbackSection.yourComment')}<textarea value={body} rows={3} maxLength={2000} onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${labelClass} w-40 break-words`}>{t('FeedbackSection.timecode')}<input value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} placeholder="4:05" aria-describedby={timeError ? 'timecode-error' : undefined} /></label>
            <Button type="submit" disabled={add.pending}>{t('common:post')}</Button>
          </div>
          {timeError && <p id="timecode-error" role="alert" className="text-sm text-danger">{t('FeedbackSection.timeError')}</p>}
          <Errors errors={[...add.errors, ...hide.errors]} />
        </form>
      )}
    </section>
  );
}

export function FilmPage({ kind }: { kind: FilmKind }) {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  // Keeps the page (and its player) in place while a note saves.
  const { data: film, isLoading } = useQuery({ queryKey: ['film', id, viewer.member?.id, version], queryFn: () => getFilm(viewer, id), placeholderData: (prev) => (prev?.id === id ? prev : undefined) });
  const copy = COPY[kind];
  const L = useCollabLabels();
  const { t } = L;
  const vote = useAdminMutation((voted: boolean) => voteForFilm(viewer, id, voted));
  const withdraw = useAdminMutation(() => withdrawFilm(viewer, id));
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Skeleton className="h-80" />;
  if (!film || film.kind !== kind) return <EmptyState page title={t(`Films.${kind}.missing`)} action={<ButtonLink to={copy.path} variant="secondary">{t('FilmPage.backTo', { title: t(`Films.${kind}.title`) })}</ButtonLink>} />;
  const mine = film.owner.id === viewer.member?.id;
  const d = film.details;
  const poster = d?.poster ? <FilmPoster path={d.poster.url ?? d.poster.path} alt={t('FilmDetails.posterAlt', { title: film.title })} className="w-full rounded-lg border border-line shadow-lg" /> : null;
  const header = (
    <>
      <div className="flex flex-wrap gap-2">
        {film.status !== 'listed' && <Pill>{t(`FilmStatus.${film.status}`)}</Pill>}
        {kind === 'rough_cut' && <Pill>{L.audience(film.audience)}</Pill>}
        {film.awards.map((a) => <Pill key={a.id} tone="tungsten">{a.title}</Pill>)}
      </div>
      <div className={d ? 'mt-3 flex flex-col gap-5 sm:flex-row' : 'mt-3'}>
        {poster && <div className="w-40 shrink-0 sm:w-48">{poster}</div>}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-4xl">{film.title}</h1>
          {d && <FilmFacts film={film} className="mt-3" />}
          <p dir="auto" className="mt-3 text-lg">{film.logline}</p>
          {film.synopsis && <p className="mt-3 max-w-prose whitespace-pre-line text-sm leading-relaxed text-muted">{film.synopsis}</p>}
          <FilmLaurels details={d} className="mt-5" />
        </div>
      </div>
      <div className="mt-4 text-sm"><MemberChip member={film.owner} note={`${film.runtimeMinutes && !d ? `${t('FilmCard.minutes', { n: film.runtimeMinutes })} · ` : ''}${shortDate(film.listedAt ?? film.createdAt)}`} /></div>
      {d && d.people.length > 0 && <div className="mt-5 border-t border-line pt-4"><FilmCredits details={d} /></div>}
      {film.credits && <p className="mt-4 whitespace-pre-line text-sm text-muted">{film.credits}</p>}
      {d && (d.trailerUrl || d.contentAdvisory) && <div className="mt-5 flex flex-col gap-3"><FilmAdvisory film={film} /><FilmTrailer film={film} /></div>}
      {mine && film.reviewNote && <p className="mt-4 border-s-2 border-tungsten ps-3 text-sm">{t('FilmPage.moderatorNote', { note: film.reviewNote })}</p>}
      {mine && film.awardsWaiting && <p className="mt-4 border-s-2 border-tungsten ps-3 text-sm">{t('FilmPage.awardsWaiting')}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {kind === 'screening' && film.status === 'listed' && (
          mine ? <p className="text-sm text-muted">{t('FilmCard.votes', { count: film.votes })}</p>
            : viewer.member && <Button type="button" variant={film.votedByMe ? 'secondary' : 'primary'} aria-pressed={film.votedByMe} onClick={() => vote.run(!film.votedByMe)}>{film.votedByMe ? t('FilmPage.voted') : t('FilmPage.vote')} · {film.votes}</Button>
        )}
        {(mine || canModerate(viewer)) && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('FilmPage.edit')}</Button>}
        {(mine || isSuperAdmin(viewer)) && <Button type="button" variant="ghost" onClick={() => { if (window.confirm(t('FilmPage.confirmTakeDown', { title: film.title }))) withdraw.run(undefined); }}>{t('FilmPage.takeDown')}</Button>}
      </div>
      <Errors errors={[...vote.errors, ...withdraw.errors]} />
      {kind === 'screening' && canModerate(viewer) && !mine && <ReviewPanel film={film} />}
      {isSuperAdmin(viewer) && film.status === 'listed' && <AwardsPanel film={film} />}
      {editing && <EditFilmDialog film={film} onClose={() => setEditing(false)} />}
    </>
  );
  return (
    <div>
      <Link to={copy.path} className="text-sm text-muted hover:text-tungsten"><TextArrow to="back" /> {t(`Films.${kind}.title`)}</Link>
      <Card className="mt-3 overflow-hidden">
        {film.insight ? (
          <div className="pb-6"><InsightPanel film={film}><div className="mt-4">{header}</div></InsightPanel></div>
        ) : (
          <>
            <FilmPlayer url={film.videoUrl} title={film.title} />
            <div className="p-6">
              {header}
              <FeedbackSection film={film} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
