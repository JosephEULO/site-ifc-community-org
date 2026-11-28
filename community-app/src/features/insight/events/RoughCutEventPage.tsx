/**
 * One Rough Cuts event: its details, the lineup in screening order (each film opens on its own page, where viewers leave
 * Insight's private notes), your own entry, and for the Super Admin the review queue and the lineup order.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { decideEntry, getEvent, orderLineup, withdrawEntry, type EntryDecision, type EventEntry, type RoughCutEventDetail } from '@/core/roughCutEvents';
import { Button, ButtonLink, EmptyState, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';
import { filmStill, MemberChip, Poster } from '../../collab/shared';
import { EventDialog } from './EventDialog';
import { SendFilmDialog } from './SendFilmDialog';
import { EntryStatusPill, EventStatusPill, FeedbackAsked, whenText } from './parts';
import { stageLabel } from '../labels';

function LineupItem({ entry: n, place, admin, onMove, first, last }: { entry: EventEntry; place: number; admin: boolean; onMove: (dir: -1 | 1) => void; first: boolean; last: boolean }) {
  const { t } = useT('insight');
  const f = n.film!;
  return (
    <li className="grid gap-4 border-t border-line p-4 first:border-t-0 sm:grid-cols-[3rem_9rem_1fr_auto] sm:items-center">
      <span className="font-display text-3xl text-tungsten" aria-label={t('RoughCutEventPage.slot', { n: place })}>{place}</span>
      <Link to={`/rough-cuts/${f.id}`} className="block"><Poster still={filmStill(f.videoUrl, f.title)} icon="roughcuts" className="h-20" /></Link>
      <div className="flex min-w-0 flex-col gap-2">
        <Link to={`/rough-cuts/${f.id}`} className="font-medium hover:text-tungsten">{f.title}</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {n.member && <MemberChip member={n.member} />}
          {f.runtimeMinutes ? <span>{t('SendFilmDialog.minutes', { n: f.runtimeMinutes })}</span> : null}
          {f.stage ? <span>{stageLabel(f.stage)}</span> : null}
        </div>
        <FeedbackAsked feedback={n.feedback} />
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink to={`/rough-cuts/${f.id}`} variant="secondary">{t('RoughCutEventPage.watch')}</ButtonLink>
        {admin && <>
          <Button type="button" variant="ghost" disabled={first} onClick={() => onMove(-1)}>{t('RoughCutEventPage.up')}<span className="sr-only"> {f.title}</span></Button>
          <Button type="button" variant="ghost" disabled={last} onClick={() => onMove(1)}>{t('RoughCutEventPage.down')}<span className="sr-only"> {f.title}</span></Button>
        </>}
      </div>
    </li>
  );
}

function ReviewRow({ entry: n, full }: { entry: EventEntry; full: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const [note, setNote] = useState(n.hostNote);
  const decide = useAdminMutation((d: EntryDecision) => decideEntry(viewer, n.id, d, note));
  const f = n.film;
  return (
    <li className="flex flex-col gap-3 border-t border-line p-4 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {f ? <Link to={`/rough-cuts/${f.id}`} className="font-medium hover:text-tungsten">{f.title}</Link> : <span className="font-medium">{t('RoughCutEventPage.filmGone')}</span>}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {n.member && <MemberChip member={n.member} />}
            {f?.runtimeMinutes ? <span>{t('SendFilmDialog.minutes', { n: f.runtimeMinutes })}</span> : null}
            {f?.stage ? <span>{stageLabel(f.stage)}</span> : null}
            {f?.genre ? <span>{f.genre}</span> : null}
          </div>
        </div>
        <EntryStatusPill status={n.status} />
      </div>
      <FeedbackAsked feedback={n.feedback} withQuestions />
      {n.status !== 'withdrawn' && (
        <>
          <label className="flex flex-col gap-1 text-xs text-muted">{t('RoughCutEventPage.noteLabel')}<input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder={t('RoughCutEventPage.notePlaceholder')} /></label>
          <div className="flex flex-wrap gap-2">
            {n.status !== 'approved' && <Button type="button" disabled={decide.pending || full} onClick={() => decide.run('approved')}>{t('RoughCutEventPage.approve')}</Button>}
            {n.status !== 'declined' && <Button type="button" variant="secondary" disabled={decide.pending} onClick={() => decide.run('declined')}>{t('RoughCutEventPage.decline')}</Button>}
            {n.status !== 'waiting' && <Button type="button" variant="ghost" disabled={decide.pending} onClick={() => decide.run('waiting')}>{t('RoughCutEventPage.backToWaiting')}</Button>}
          </div>
          {full && n.status !== 'approved' && <p className="text-xs text-muted">{t('RoughCutEventPage.full')}</p>}
        </>
      )}
      <Errors errors={decide.errors} />
    </li>
  );
}

const FILTERS = ['waiting', 'approved', 'declined', 'all'] as const;

function ReviewQueue({ event: e }: { event: RoughCutEventDetail }) {
  const { t } = useT('insight');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('waiting');
  const entries = (e.entries ?? []).filter((n) => (filter === 'all' ? n.status !== 'withdrawn' : n.status === filter));
  const count = (f: (typeof FILTERS)[number]) => (e.entries ?? []).filter((n) => (f === 'all' ? n.status !== 'withdrawn' : n.status === f)).length;
  return (
    <section aria-labelledby="event-review" className="mt-8 border border-line">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <h2 id="event-review" className="font-display text-xl">{t('RoughCutEventPage.reviewTitle')}</h2>
        <div role="group" aria-label={t('RoughCutEventPage.filter')} className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`border px-3 py-1 text-xs ${filter === f ? 'border-tungsten text-tungsten' : 'border-line text-muted'}`}>{t(`RoughCutEventPage.filters.${f}`, { n: count(f) })}</button>
          ))}
        </div>
      </div>
      {entries.length ? <ul>{entries.map((n) => <ReviewRow key={n.id} entry={n} full={e.approvedCount >= e.slots} />)}</ul>
        : <p className="p-4 text-sm text-muted">{filter === 'waiting' ? t('RoughCutEventPage.caughtUp') : t('RoughCutEventPage.nothingHere')}</p>}
    </section>
  );
}

export function RoughCutEventPage() {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const version = useSession((s) => s.storeVersion);
  const admin = isSuperAdmin(viewer);
  const { data: e, isLoading } = useQuery({ queryKey: ['rough-cut-event', id, viewer.member?.id, version], queryFn: () => getEvent(viewer, id) });
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const withdraw = useAdminMutation((entryId: string) => withdrawEntry(viewer, entryId));
  const move = useAdminMutation((order: string[]) => orderLineup(viewer, id, order));
  if (isLoading) return <Skeleton className="h-60" />;
  if (!e || (!isModuleOn('rough_cut_events') && !admin)) return <EmptyState page title={t('RoughCutEventPage.missing')}><Link to="/rough-cuts" className="text-tungsten">{t('RoughCutEventPage.back')}</Link></EmptyState>;
  const mine = e.myEntry;
  const lineupIds = e.lineup.map((n) => n.id);
  const reorder = (i: number, dir: -1 | 1) => {
    const next = [...lineupIds];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    next.splice(j, 0, ...next.splice(i, 1));
    move.run(next);
  };
  return (
    <div>
      <p className="mb-3"><Link to="/rough-cuts" className="text-sm text-muted hover:text-tungsten">← {t('RoughCutEventPage.back')}</Link></p>
      <PageHeader eyebrow={t('RoughCutEventPage.eyebrow')} title={e.title}
        actions={<div className="flex flex-wrap items-center gap-2"><EventStatusPill event={e} />{admin && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('RoughCutEventPage.edit')}</Button>}</div>}>
        {e.description}
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
        <section aria-labelledby="lineup-title" className="border border-line">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
            <h2 id="lineup-title" className="font-display text-2xl">{t('RoughCutEventPage.lineup')}</h2>
            <span className="text-xs text-muted">{t('RoughCutEvents.inLineup', { n: e.approvedCount, slots: e.slots })}</span>
          </div>
          {e.lineup.length ? (
            <ol>{e.lineup.map((n, i) => <LineupItem key={n.id} entry={n} place={i + 1} admin={admin} first={i === 0} last={i === e.lineup.length - 1} onMove={(dir) => reorder(i, dir)} />)}</ol>
          ) : <p className="p-4 text-sm text-muted">{t('RoughCutEventPage.noLineup')}</p>}
          <Errors errors={move.errors} />
        </section>
        <aside className="flex flex-col gap-4 border border-line p-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">{t('RoughCutEventPage.when')}</dt><dd>{whenText(e.startsAt)}</dd>
            {e.place ? <><dt className="text-muted">{t('RoughCutEventPage.where')}</dt><dd>{e.place}</dd></> : null}
            {e.submissionsCloseAt ? <><dt className="text-muted">{t('RoughCutEventPage.submitBy')}</dt><dd>{whenText(e.submissionsCloseAt)}</dd></> : null}
            <dt className="text-muted">{t('RoughCutEventPage.length')}</dt><dd>{e.maxMinutes ? t('RoughCutEventPage.upTo', { n: e.maxMinutes }) : t('RoughCutEventPage.anyLength')}</dd>
          </dl>
          {mine ? (
            <div className="flex flex-col gap-2 border border-line bg-surface-2 p-3">
              <span className="text-xs text-muted">{t('RoughCutEventPage.yourFilm')}</span>
              <Link to={`/rough-cuts/${mine.filmId}`} className="font-medium hover:text-tungsten">{mine.filmTitle}</Link>
              <span><EntryStatusPill status={mine.status} /></span>
              {mine.hostNote && <p className="text-xs text-muted">{t('RoughCutEventPage.hostNote', { note: mine.hostNote })}</p>}
              {(mine.status === 'waiting' || mine.status === 'approved') && <Button type="button" variant="ghost" disabled={withdraw.pending} onClick={() => withdraw.run(mine.id)}>{t('RoughCutEventPage.withdraw')}</Button>}
              {mine.status === 'declined' && e.accepting && <Button type="button" variant="secondary" onClick={() => setSending(true)}>{t('RoughCutEventPage.sendAnother')}</Button>}
              <Errors errors={withdraw.errors} />
            </div>
          ) : e.accepting && viewer.member ? (
            <div className="flex flex-col gap-2">
              <Button type="button" onClick={() => setSending(true)}>{t('RoughCutEventPage.send')}</Button>
              <p className="text-xs text-muted">{t('RoughCutEventPage.sendHelp')}</p>
            </div>
          ) : null}
        </aside>
      </div>
      {admin && <ReviewQueue event={e} />}
      {sending && <SendFilmDialog event={e} onClose={() => setSending(false)} />}
      {editing && <EventDialog event={e} onClose={() => setEditing(false)} />}
    </div>
  );
}
