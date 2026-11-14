import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  addFeedback, AUDIENCE_LABELS, COLLAB_IS_DEMO, formatTimecode, getFilm, giveAward, hideFeedback, listFeedback, listFilms, parseTimecode,
  postingAccess, removeAward, reviewFilm, submitFilm, voteForFilm, withdrawFilm, type Film, type FilmAudience, type FilmKind, type NewFilm,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { FilmPlayer, filmStill, MemberChip, Poster, shortDate } from './shared';
import { InsightPanel } from '../insight/InsightPanel';
import { SubmitInsightDialog } from '../insight/SubmitInsightDialog';
import { EditFilmDialog } from './EditFilmDialog';

const COPY: Record<FilmKind, { title: string; path: string; label: string; intro: string; empty: string }> = {
  rough_cut: {
    title: 'Rough Cuts', path: '/rough-cuts', label: 'rough cut',
    intro: 'Works in progress shared for honest notes. Leave feedback at a time code so the filmmaker can find the moment.',
    empty: 'No rough cuts shared yet.',
  },
  screening: {
    title: 'The Screening room', path: '/screening', label: 'film',
    intro: 'Finished films from the community. A moderator looks at each one before it’s listed. Vote for the ones that stay with you.',
    empty: 'No films in the Screening room yet.',
  },
};

const STATUS_LABEL: Record<Film['status'], string> = { pending: 'Waiting for review', listed: 'Listed', declined: 'Not listed', withdrawn: 'Taken down' };

export function FilmCard({ film: f }: { film: Film }) {
  const copy = COPY[f.kind];
  return (
    <Link to={`${copy.path}/${f.id}`} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      <Poster still={filmStill(f.videoUrl, f.title)} icon={f.kind === 'rough_cut' ? 'roughcuts' : 'screening'} className="h-36" />
      <div className="p-4">
        <div className="flex flex-wrap gap-1.5">{f.insight && <Pill tone="tungsten">Insight</Pill>}{f.status !== 'listed' && <Pill>{STATUS_LABEL[f.status]}</Pill>}{f.awards.map((a) => <Pill key={a.id} tone="tungsten">{a.title}</Pill>)}</div>
        <p className="mt-1 font-medium">{f.title}</p>
        <p className="mt-1 line-clamp-2 text-sm text-muted">{f.logline}</p>
        <p className="mt-2 text-xs text-muted">{f.owner.displayName}{f.runtimeMinutes ? ` · ${f.runtimeMinutes} min` : ''}{f.kind === 'screening' ? ` · ${f.votes} ${f.votes === 1 ? 'vote' : 'votes'}` : ''}</p>
      </div>
    </Link>
  );
}

export function SubmitFilmDialog({ kind, challengeId = null, onClose }: { kind: FilmKind; challengeId?: string | null; onClose: () => void }) {
  const { viewer } = useViewer();
  const [input, setInput] = useState<NewFilm>({ kind, title: '', logline: '', videoUrl: '', runtimeMinutes: null, credits: '', feedbackWanted: '', audience: 'members', challengeId, consentRights: false, consentPeople: false });
  const set = <K extends keyof NewFilm>(k: K, v: NewFilm[K]) => setInput((i) => ({ ...i, [k]: v }));
  const send = useAdminMutation(() => submitFilm(viewer, input), onClose);
  const rough = kind === 'rough_cut';
  return (
    <AdminDialog
      title={challengeId ? 'Enter a film in this challenge' : rough ? 'Share a rough cut' : 'Submit a film to the Screening room'}
      description={rough ? 'Your cut shows from YouTube or Vimeo; nothing is uploaded here. Unlisted links work.' : 'Your film shows from YouTube or Vimeo; nothing is uploaded here. A moderator reviews it before it’s listed.'}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Logline<textarea value={input.logline} rows={2} maxLength={300} onChange={(e) => set('logline', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>YouTube or Vimeo link<input type="url" value={input.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} className={inputClass} placeholder="https://vimeo.com/…" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Runtime in minutes (optional)<input type="number" min={1} max={300} value={input.runtimeMinutes ?? ''} onChange={(e) => set('runtimeMinutes', e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>
          {rough && (
            <label className={labelClass}>Who can watch<select value={input.audience} onChange={(e) => set('audience', e.target.value as FilmAudience)} className={inputClass}>{(Object.keys(AUDIENCE_LABELS) as FilmAudience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}</select></label>
          )}
        </div>
        <label className={labelClass}>Credits (optional)<textarea value={input.credits} rows={2} maxLength={1500} onChange={(e) => set('credits', e.target.value)} className={inputClass} /></label>
        {rough && <label className={labelClass}>What notes you want (optional)<input value={input.feedbackWanted} maxLength={500} onChange={(e) => set('feedbackWanted', e.target.value)} className={inputClass} placeholder="Pacing in the second act, the ending" /></label>}
        <fieldset className="flex flex-col gap-2 border border-line p-3 text-sm">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Before you share</legend>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentRights} onChange={(e) => set('consentRights', e.target.checked)} />I made this film or have the rights to share it, including its music.</label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentPeople} onChange={(e) => set('consentPeople', e.target.checked)} />Everyone on screen agreed to be shown to community members.</label>
        </fieldset>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={send.pending}>{rough ? 'Share rough cut' : 'Submit for review'}</Button></div>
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
  const copy = COPY[kind];
  const access = postingAccess(viewer);
  const canShare = kind === 'rough_cut' ? access.canShareRoughCut : access.canSubmitScreening;
  const mod = canModerate(viewer);
  const pending = (data ?? []).filter((f) => f.status === 'pending' && mod && f.owner.id !== viewer.member?.id);
  const rest = (data ?? []).filter((f) => !pending.includes(f));
  return (
    <div>
      <PageHeader eyebrow="Watch" title={copy.title} actions={<div className="flex items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>Sample films</MockBadge>}{canShare && <Button type="button" onClick={() => setSharing(true)}>{kind === 'rough_cut' ? 'Share a rough cut' : 'Submit a film'}</Button>}</div>}>
        {copy.intro}{kind === 'rough_cut' && !access.canShareRoughCut && viewer.member ? ' Sharing starts at the Filmmaker tier.' : ''}
      </PageHeader>
      {pending.length > 0 && (
        <section aria-labelledby="review-title" className="mb-8">
          <h2 id="review-title" className="font-display text-2xl">Waiting for your review ({pending.length})</h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{pending.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>
        </section>
      )}
      {isLoading ? <Skeleton className="h-40" /> : !rest.length ? <EmptyState level="h2" title={copy.empty}>{canShare ? 'Be the first to share one.' : ''}</EmptyState> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rest.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>
      )}
      {sharing && (kind === 'rough_cut' ? <SubmitInsightDialog onClose={() => setSharing(false)} /> : <SubmitFilmDialog kind={kind} onClose={() => setSharing(false)} />)}
    </div>
  );
}

function ReviewPanel({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const [note, setNote] = useState(film.reviewNote ?? '');
  const review = useAdminMutation((decision: 'listed' | 'declined') => reviewFilm(viewer, film.id, decision, note));
  return (
    <section aria-labelledby="film-review" className="mt-6 border border-line p-4">
      <h2 id="film-review" className="font-display text-xl">Moderator review</h2>
      <p className="mt-1 text-sm text-muted">The filmmaker gets a notification with your note.</p>
      <label className={`${labelClass} mt-3`}>Note to the filmmaker (optional)<textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        {film.status !== 'listed' && <Button type="button" onClick={() => review.run('listed')}>List it</Button>}
        {film.status !== 'declined' && <Button type="button" variant="ghost" onClick={() => review.run('declined')}>Don’t list it</Button>}
      </div>
      <Errors errors={review.errors} />
    </section>
  );
}

function AwardsPanel({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const [title, setTitle] = useState('');
  const give = useAdminMutation(() => giveAward(viewer, film.id, title), () => setTitle(''));
  const remove = useAdminMutation((id: string) => removeAward(viewer, id));
  return (
    <section aria-labelledby="film-awards" className="mt-6 border border-line p-4">
      <h2 id="film-awards" className="font-display text-xl">Awards</h2>
      {film.awards.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">{film.awards.map((a) => <li key={a.id} className="flex items-center gap-1"><Pill tone="tungsten">{a.title}</Pill><Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => remove.run(a.id)}>Remove{' '}<span className="sr-only">{a.title}</span></Button></li>)}</ul>
      )}
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); give.run(undefined); }}>
        <label className={`${labelClass} flex-1`}>Give an award<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder="Best Short, Fall Challenge" /></label>
        <Button type="submit" variant="secondary" disabled={give.pending}>Give award</Button>
      </form>
      <Errors errors={[...give.errors, ...remove.errors]} />
    </section>
  );
}

function FeedbackSection({ film }: { film: Film }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['film-feedback', film.id, viewer.member?.id, version], queryFn: () => listFeedback(viewer, film.id) });
  const [body, setBody] = useState('');
  const [at, setAt] = useState('');
  const [timeError, setTimeError] = useState('');
  const add = useAdminMutation(({ seconds }: { seconds: number | null }) => addFeedback(viewer, film.id, body, seconds), () => { setBody(''); setAt(''); });
  const hide = useAdminMutation(({ id, hidden }: { id: string; hidden: boolean }) => hideFeedback(viewer, id, hidden));
  const mod = canModerate(viewer);
  const submit = () => {
    const seconds = at.trim() ? parseTimecode(at) : null;
    if (at.trim() && seconds === null) return setTimeError('Write the time as minutes:seconds, like 4:05.');
    setTimeError('');
    add.run({ seconds });
  };
  return (
    <section aria-labelledby="film-feedback" className="mt-8">
      <h2 id="film-feedback" className="font-display text-2xl">{film.kind === 'rough_cut' ? 'Notes' : 'Comments'} ({data?.length ?? 0})</h2>
      {film.kind === 'rough_cut' && film.feedbackWanted && <p className="mt-1 text-sm text-muted">The filmmaker is looking for notes on: {film.feedbackWanted}</p>}
      <ul className="mt-4 flex flex-col gap-3">
        {(data ?? []).map((f) => (
          <li key={f.id} className={`border border-line p-4 ${f.hidden ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <MemberChip member={f.author} note={shortDate(f.createdAt)} />
              <div className="flex items-center gap-2">
                {f.atSeconds !== null && <Pill tone="tungsten">At {formatTimecode(f.atSeconds)}</Pill>}
                {f.hidden && <Pill>Hidden</Pill>}
                {mod && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => hide.run({ id: f.id, hidden: !f.hidden })}>{f.hidden ? 'Restore' : 'Hide'}{' '}<span className="sr-only">note from {f.author.displayName}</span></Button>}
              </div>
            </div>
            <p className="mt-2 whitespace-pre-line text-sm">{f.body}</p>
          </li>
        ))}
      </ul>
      {film.status === 'listed' && viewer.member && (
        <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className={labelClass}>{film.kind === 'rough_cut' ? 'Your note' : 'Your comment'}<textarea value={body} rows={3} maxLength={2000} onChange={(e) => setBody(e.target.value)} className={inputClass} /></label>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${labelClass} w-40`}>At time code (optional)<input value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} placeholder="4:05" aria-describedby={timeError ? 'timecode-error' : undefined} /></label>
            <Button type="submit" disabled={add.pending}>Post</Button>
          </div>
          {timeError && <p id="timecode-error" role="alert" className="text-sm text-danger">{timeError}</p>}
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
  const vote = useAdminMutation((voted: boolean) => voteForFilm(viewer, id, voted));
  const withdraw = useAdminMutation(() => withdrawFilm(viewer, id));
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Skeleton className="h-80" />;
  if (!film || film.kind !== kind) return <EmptyState page title={`This ${copy.label} isn’t here`} action={<ButtonLink to={copy.path} variant="secondary">Back to {copy.title}</ButtonLink>} />;
  const mine = film.owner.id === viewer.member?.id;
  const header = (
    <>
      <div className="flex flex-wrap gap-2">
        {film.status !== 'listed' && <Pill>{STATUS_LABEL[film.status]}</Pill>}
        {kind === 'rough_cut' && <Pill>{AUDIENCE_LABELS[film.audience]}</Pill>}
        {film.awards.map((a) => <Pill key={a.id} tone="tungsten">{a.title}</Pill>)}
      </div>
      <h1 className="mt-3 font-display text-4xl">{film.title}</h1>
      <p className="mt-2 text-lg">{film.logline}</p>
      <div className="mt-3 text-sm"><MemberChip member={film.owner} note={`${film.runtimeMinutes ? `${film.runtimeMinutes} min · ` : ''}${shortDate(film.listedAt ?? film.createdAt)}`} /></div>
      {film.credits && <p className="mt-4 whitespace-pre-line text-sm text-muted">{film.credits}</p>}
      {mine && film.reviewNote && <p className="mt-4 border-l-2 border-tungsten pl-3 text-sm">Moderator note: {film.reviewNote}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {kind === 'screening' && film.status === 'listed' && (
          mine ? <p className="text-sm text-muted">{film.votes} {film.votes === 1 ? 'vote' : 'votes'}</p>
            : viewer.member && <Button type="button" variant={film.votedByMe ? 'secondary' : 'primary'} aria-pressed={film.votedByMe} onClick={() => vote.run(!film.votedByMe)}>{film.votedByMe ? 'Voted' : 'Vote for this film'} · {film.votes}</Button>
        )}
        {(mine || canModerate(viewer)) && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Edit film</Button>}
        {mine && <Button type="button" variant="ghost" onClick={() => { if (window.confirm(`Take “${film.title}” down? Its notes go with it from view.`)) withdraw.run(undefined); }}>Take it down</Button>}
      </div>
      <Errors errors={[...vote.errors, ...withdraw.errors]} />
      {kind === 'screening' && canModerate(viewer) && !mine && <ReviewPanel film={film} />}
      {isSuperAdmin(viewer) && film.status === 'listed' && <AwardsPanel film={film} />}
      {editing && <EditFilmDialog film={film} onClose={() => setEditing(false)} />}
    </>
  );
  return (
    <div>
      <Link to={copy.path} className="text-sm text-muted hover:text-tungsten">← {copy.title}</Link>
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
