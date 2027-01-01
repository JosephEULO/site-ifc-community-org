import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  castChallengeVote, challengePhase, challengeScriptUrl, clearChallengeVote, deleteChallenge, getChallenge, isScript, listChallengeEntries,
  publishChallengeResults, setChallengeEntryAward, setChallengeEntryHidden, submitChallengeEntry, votingOpen, withdrawChallengeEntry,
  type Challenge, type ChallengeEntry,
} from '@/core/challenges';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, Notice, Skeleton } from '@/design-system';
import { ChallengeFormDialog } from './ChallengeFormDialog';
import { CrewEnterAs, CrewOnEntry } from '@/features/crews/CrewEnterAs';
import { ChapterBoard, InterChapterToggle, ShowOnBoardBox } from '@/features/chapters/ChapterBoard';
import { useT } from '@/core/i18n';
import { ChallengesGate, kindLabel, PhaseBadge, PlainText, useChallenges, when } from './ChallengeParts';

// Challenges made before this module were Projects marked "Challenge"; their old links still open them.
const LegacyChallengePage = lazy(() => import('@/features/collab/ProjectPage').then((m) => ({ default: () => <m.ProjectPage kind="Challenge" /> })));

/** One challenge: the brief and the calendar, the member's entry, the gallery after the deadline, and the team's tools. */
export function ChallengePage() {
  const { t } = useT('challenges');
  const { id: slug = '' } = useParams();
  const { viewer, key, access, loading } = useChallenges();
  const challenge = useQuery({ queryKey: ['challenges', 'one', slug, ...key], queryFn: () => getChallenge(viewer, slug), enabled: Boolean(access?.visible) });
  const entries = useQuery({ queryKey: ['challenges', 'entries', challenge.data?.id, ...key], queryFn: () => listChallengeEntries(viewer, challenge.data!.id), enabled: Boolean(challenge.data) });
  const [editing, setEditing] = useState(false);
  if (loading || (access?.visible && challenge.isLoading)) return <Skeleton className="h-96" />;
  const c = challenge.data;
  if (access?.visible && !c) return <Suspense fallback={<Skeleton className="h-96" />}><LegacyChallengePage /></Suspense>;
  return (
    <ChallengesGate access={access}>
      {!c ? null : (
        <div className="flex flex-col gap-8">
          <p className="text-sm"><Link to="/challenges" className="text-muted hover:text-tungsten">{t('ChallengePage.all')}</Link></p>
          <header className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2"><p className="label-caps text-tungsten">{kindLabel(c.kind)}{c.kind === 'script_to_screen' ? ` · ${t('ChallengePage.yearly')}` : ''}</p><PhaseBadge challenge={c} />{!c.published && <span className="text-xs text-muted">{t('ChallengePage.notPublished')}</span>}</div>
            <h1 className="font-display text-4xl leading-tight sm:text-5xl">{c.title}</h1>
            <p className="max-w-3xl text-lg text-text/90">{c.summary}</p>
            {c.prize && <p className="text-sm"><span className="text-muted">{t('ChallengePage.prize')}</span> {c.prize}</p>}
            {access?.staff && <StaffBar challenge={c} onEdit={() => setEditing(true)} />}
          </header>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="flex flex-col gap-6">
              {c.brief && <section aria-labelledby="ch-brief" className="flex flex-col gap-2"><h2 id="ch-brief" className="font-display text-2xl">{t('ChallengePage.brief')}</h2><PlainText text={c.brief} /></section>}
              {c.rules && <section aria-labelledby="ch-rules" className="flex flex-col gap-2"><h2 id="ch-rules" className="font-display text-2xl">{t('ChallengePage.rules')}</h2><PlainText text={c.rules} /></section>}
              <Gallery challenge={c} entries={entries.data ?? []} loading={entries.isLoading} />
              <ChapterBoard challenge={c} />
            </div>
            <aside className="flex flex-col gap-6">
              <Calendar challenge={c} />
              <EntryBox challenge={c} entries={entries.data ?? []} />
            </aside>
          </div>
          {editing && <ChallengeFormDialog challenge={c} onClose={() => setEditing(false)} />}
        </div>
      )}
    </ChallengesGate>
  );
}

function Calendar({ challenge: c }: { challenge: Challenge }) {
  const { t } = useT('challenges');
  const script = isScript(c);
  const rows: [string, string, string | null][] = [
    [t('Calendar.kickoff'), `${when(c.kickoffAt)} · ${c.kickoffLocation}`, c.kickoffEventId],
    [script ? t('Calendar.writingPeriod') : t('Calendar.productionPeriod'), t('Calendar.range', { from: when(c.productionStartsAt), to: when(c.productionEndsAt) }), null],
    [t('Calendar.deadline'), when(c.deadlineAt), null],
    ...(c.screeningAt ? [[script ? t('Calendar.winnerAnnounced') : t('Calendar.screening'), `${when(c.screeningAt)} · ${c.screeningLocation}`, c.screeningEventId] as [string, string, string | null]] : []),
  ];
  return (
    <Card as="section" aria-labelledby="ch-calendar" className="flex flex-col gap-3 p-5">
      <h2 id="ch-calendar" className="font-display text-xl">{t('Calendar.heading')}</h2>
      <ol className="flex flex-col gap-3">
        {rows.map(([label, value, eventId]) => (
          <li key={label} className="border-s-2 border-tungsten/50 ps-3 text-sm">
            <p className="label-caps text-muted">{label}</p>
            <p>{value}</p>
            {eventId && <Link to={`/events/${eventId}`} className="text-xs text-tungsten hover:underline">{t('Calendar.seeInEvents')}<span className="sr-only">: {label}</span></Link>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function EntryBox({ challenge: c, entries }: { challenge: Challenge; entries: ChallengeEntry[] }) {
  const { t } = useT('challenges');
  const { access } = useChallenges();
  const phase = challengePhase(c);
  const mine = entries.find((e) => e.mine);
  if (!access?.canEnter) {
    if (phase !== 'open') return null;
    return <Card className="p-5 text-sm"><p className="mb-3">{t('EntryBox.membersEnter')}</p><ButtonLink to="/sign-in" variant="secondary">{t('EntryBox.signIn')}</ButtonLink></Card>;
  }
  if (phase === 'upcoming') return <Card className="p-5 text-sm text-muted">{t('EntryBox.opensAt', { when: when(c.kickoffAt) })}</Card>;
  if (phase !== 'open') {
    return mine ? <Card className="p-5 text-sm"><p className="font-medium">{t('EntryBox.youEntered', { title: mine.title })}</p><p className="text-muted">{t('EntryBox.passed')}</p></Card> : null;
  }
  return <EntryForm challenge={c} mine={mine} />;
}

function EntryForm({ challenge: c, mine }: { challenge: Challenge; mine: ChallengeEntry | undefined }) {
  const { t } = useT('challenges');
  const { viewer, refresh } = useChallenges();
  const script = isScript(c);
  const [title, setTitle] = useState(mine?.title ?? '');
  const [logline, setLogline] = useState(mine?.logline ?? '');
  const [credits, setCredits] = useState(mine?.credits ?? '');
  const [filmUrl, setFilmUrl] = useState(mine?.filmUrl ?? '');
  const [scriptFile, setScriptFile] = useState<File | null>(null);
  const [rights, setRights] = useState(Boolean(mine));
  // Independent Crews: a crew's Producer or a Co-lead can enter for the crew.
  const [crewId, setCrewId] = useState(mine?.crew?.id ?? '');
  // Chapter vs chapter: whether the entrant's name shows on the leaderboard (left out until touched, so it keeps their choice).
  const [showOnBoard, setShowOnBoard] = useState<boolean | undefined>(undefined);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Card as="section" aria-labelledby="ch-enter" className="flex flex-col gap-3 p-5">
      <h2 id="ch-enter" className="font-display text-xl">{mine ? t('EntryForm.yourEntry') : t('EntryForm.enter')}</h2>
      <p className="text-xs text-muted">{t(mine ? 'EntryForm.changeIt' : 'EntryForm.changeEntry', { when: when(c.deadlineAt) })}</p>
      <form className="flex flex-col gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await submitChallengeEntry(viewer, c.id, { title, logline, credits, filmUrl, scriptFile, rightsConfirmed: rights, crewId, ...(showOnBoard !== undefined ? { showOnChapterBoard: showOnBoard } : {}) });
        setBusy(false);
        setErrors(r.ok ? [] : r.errors); setSaved(r.ok);
        if (r.ok) { setScriptFile(null); void refresh(); }
      }}>
        <CrewEnterAs value={crewId} onChange={setCrewId} />
        <label className={fieldLabelClass}>{script ? t('EntryForm.scriptTitle') : t('EntryForm.filmTitle')}<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('EntryForm.logline')}<textarea value={logline} rows={2} maxLength={300} onChange={(e) => setLogline(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        {script ? (
          <label className={fieldLabelClass}>{t('EntryForm.script')}
            <input type="file" accept="application/pdf" onChange={(e) => setScriptFile(e.target.files?.[0] ?? null)} className="mt-1 block text-sm normal-case tracking-normal" />
            {mine?.scriptName && !scriptFile && <span className="mt-1 block text-xs normal-case tracking-normal text-muted">{t('EntryForm.uploaded', { name: mine.scriptName })}</span>}
          </label>
        ) : (
          <label className={fieldLabelClass}>{t('EntryForm.filmLink')}<input type="url" value={filmUrl} onChange={(e) => setFilmUrl(e.target.value)} /* i18n-ignore: example address */ placeholder="https://vimeo.com/…" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        )}
        <label className={fieldLabelClass}>{t('EntryForm.credits')}<input value={credits} maxLength={500} onChange={(e) => setCredits(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" />
          <span>{script ? t('EntryForm.rightsScript') : t('EntryForm.rightsFilm')}</span>
        </label>
        <ShowOnBoardBox challenge={c} value={showOnBoard} onChange={setShowOnBoard} />
        {script && <p className="text-xs text-muted">{t('EntryForm.scriptPrivacy')}</p>}
        <ErrorList errors={errors} />
        {saved && <Notice tone="success">{t('EntryForm.saved')}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>{mine ? t('EntryForm.save') : t('EntryForm.send')}</Button>
          {mine && (
            <Button type="button" variant="ghost" onClick={async () => {
              if (!window.confirm(t('EntryForm.confirmWithdraw'))) return;
              const r = await withdrawChallengeEntry(viewer, mine.id);
              setErrors(r.ok ? [] : r.errors); void refresh();
            }}>{t('EntryForm.withdraw')}</Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function Gallery({ challenge: c, entries, loading }: { challenge: Challenge; entries: ChallengeEntry[]; loading: boolean }) {
  const { t } = useT('challenges');
  const { access } = useChallenges();
  const phase = challengePhase(c);
  const closed = phase === 'judging' || phase === 'results';
  const visible = entries.filter((e) => !e.mine || closed || access?.staff);
  if (!closed && !access?.staff) return null;
  return (
    <section aria-labelledby="ch-gallery" className="flex flex-col gap-4">
      <h2 id="ch-gallery" className="font-display text-2xl">{phase === 'results' ? t('Gallery.winners') : t('Gallery.entries')}</h2>
      {!closed && <p className="text-sm text-muted">{t('Gallery.staffEarly')}</p>}
      {phase === 'judging' && !access?.staff && <p className="text-sm text-muted">{t('Gallery.judging')}</p>}
      {votingOpen(c) && access?.canEnter && visible.some((e) => !e.mine && !e.hidden) && (
        <p className="text-sm text-muted">{t('Gallery.voteMember')}</p>
      )}
      {votingOpen(c) && access?.staff && <p className="text-sm text-muted">{t('Gallery.voteStaff')}</p>}
      {loading ? <Skeleton className="h-32" /> : visible.length === 0 ? (
        access?.canEnter || access?.staff ? <EmptyState level="h3" title={t('Gallery.emptyTitle')}>{closed ? t('Gallery.emptyClosed') : t('Gallery.emptyOpen')}</EmptyState>
          : <p className="text-sm text-muted">{t('Gallery.signIn')}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">{visible.map((e) => <li key={e.id}><EntryCard challenge={c} entry={e} /></li>)}</ul>
      )}
    </section>
  );
}

function EntryCard({ challenge: c, entry: e }: { challenge: Challenge; entry: ChallengeEntry }) {
  const { t } = useT('challenges');
  const { viewer, access, refresh } = useChallenges();
  const [award, setAward] = useState(e.award);
  const [placement, setPlacement] = useState(e.placement ? String(e.placement) : '');
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const closed = challengePhase(c) !== 'open' && challengePhase(c) !== 'upcoming';
  const who = e.entrant?.displayName ?? t('EntryCard.aMember');
  const canVote = votingOpen(c) && Boolean(access?.canEnter) && !e.mine && !e.hidden;
  const vote = async () => {
    const r = e.myVote ? await clearChallengeVote(viewer, c.id) : await castChallengeVote(viewer, e.id);
    setErrors(r.ok ? [] : r.errors); void refresh();
  };
  const openScript = async () => {
    const url = await challengeScriptUrl(viewer, e.scriptPath);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setNote(t('EntryCard.previewScript'));
  };
  return (
    <Card as="article" className={`flex h-full flex-col gap-2 p-5 ${e.award || e.membersChoice ? 'border-tungsten/60' : ''}`}>
      {(e.award || e.membersChoice) && (
        <div className="flex flex-wrap items-center gap-2">
          {e.award && <p className="label-caps text-tungsten">{e.placement ? `${e.placement}. ` : ''}{e.award}</p>}
          {e.membersChoice && <p className="inline-flex rounded-full border border-tungsten bg-tungsten-soft px-2.5 py-0.5 text-xs text-tungsten">{t('EntryCard.membersChoice')}</p>}
        </div>
      )}
      <h3 className="font-display text-xl">{e.title}</h3>
      {e.entrant && <Link to={`/members/${e.entrant.handle}`} className="flex items-center gap-2 self-start text-sm hover:text-tungsten"><Avatar member={e.entrant} size="sm" /><span>{who}{showsAiTag(e.entrant) && <AiBadge />}</span></Link>}
      <CrewOnEntry crew={e.crew} />
      {e.logline && <p className="text-sm text-text/85">{e.logline}</p>}
      {e.credits && <p className="text-xs text-muted">{e.credits}</p>}
      {e.mine && <p className="text-xs text-tungsten">{t('EntryForm.yourEntry')}</p>}
      {e.hidden && <Notice>{e.hiddenReason ? t('EntryCard.hiddenReason', { reason: e.hiddenReason }) : t('EntryCard.hidden')}</Notice>}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {e.filmUrl && <a href={e.filmUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-sm text-tungsten hover:underline">{t('EntryCard.watch')}{" "}<span className="sr-only">{e.title}</span></a>}
        {e.scriptPath && <button type="button" onClick={() => void openScript()} className="text-sm text-tungsten hover:underline">{t('EntryCard.openScript')}<span className="sr-only">: {e.title}</span></button>}
        {!e.scriptPath && e.scriptName && <span className="text-xs text-muted">{t('EntryCard.scriptPrivate')}</span>}
      </div>
      {!isScript(c) && e.voteCount !== null && closed && <p className="text-xs text-muted">{t('EntryCard.votes', { count: e.voteCount })}</p>}
      {canVote && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={e.myVote ? 'primary' : 'secondary'} aria-pressed={e.myVote} className="px-3 py-1.5" onClick={() => void vote()}>
            {e.myVote ? t('EntryCard.yourVote') : t('EntryCard.vote')}{" "}<span className="sr-only">{t('EntryCard.forTitle', { title: e.title })}</span>
          </Button>
          {e.myVote && <span className="text-xs text-muted">{t('EntryCard.takeBack')}</span>}
        </div>
      )}
      {!access?.staff && <ErrorList errors={errors} />}
      {note && <p role="status" className="text-xs text-muted">{note}</p>}
      {access?.staff && closed && (
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
          <div className="grid grid-cols-[1fr_minmax(5rem,auto)] gap-2">
            <label className={fieldLabelClass}>{t('EntryCard.award')}<input value={award} maxLength={60} onChange={(x) => setAward(x.target.value)} placeholder={t('EntryCard.awardPlaceholder')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
            <label className={fieldLabelClass}>{t('EntryCard.place')}<input inputMode="numeric" value={placement} maxLength={2} onChange={(x) => setPlacement(x.target.value.replace(/\D/g, ''))} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          </div>
          <ErrorList errors={errors} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={async () => {
              const r = await setChallengeEntryAward(viewer, e.id, award, placement ? Number(placement) : null); setErrors(r.ok ? [] : r.errors); void refresh();
            }}>{t('EntryCard.saveAward')}{" "}<span className="sr-only">{t('EntryCard.forTitle', { title: e.title })}</span></Button>
            <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => {
              const reason = e.hidden ? '' : window.prompt(t('EntryCard.whyHide')) ?? '';
              const r = await setChallengeEntryHidden(viewer, e.id, !e.hidden, reason); setErrors(r.ok ? [] : r.errors); void refresh();
            }}>{e.hidden ? t('EntryCard.showAgain') : t('EntryCard.hide')}{" "}<span className="sr-only">{e.title}</span></Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function StaffBar({ challenge: c, onEdit }: { challenge: Challenge; onEdit: () => void }) {
  const { t } = useT('challenges');
  const { viewer, refresh } = useChallenges();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<string[]>([]);
  const closed = Date.now() > Date.parse(c.deadlineAt);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={onEdit}>{t('StaffBar.edit')}</Button>
        {closed && (
          <Button type="button" className="px-3 py-1.5" onClick={async () => { const r = await publishChallengeResults(viewer, c.id, !c.resultsPublished); setErrors(r.ok ? [] : r.errors); void refresh(); }}>
            {c.resultsPublished ? t('StaffBar.takeDown') : t('StaffBar.publish')}
          </Button>
        )}
        <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => {
          if (!window.confirm(t('StaffBar.confirmRemove', { title: c.title }))) return;
          const r = await deleteChallenge(viewer, c.id);
          if (!r.ok) return setErrors(r.errors);
          void refresh(); void navigate('/challenges');
        }}>{t('common:remove')}</Button>
        <InterChapterToggle challenge={c} onChanged={() => void refresh()} />
      </div>
      {closed && !c.resultsPublished && <p className="text-xs text-muted">{t('StaffBar.awardsHint')}</p>}
      {closed && c.resultsPublished && !isScript(c) && <p className="text-xs text-muted">{t('StaffBar.takeDownHint')}</p>}
      <ErrorList errors={errors} />
    </div>
  );
}
