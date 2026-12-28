/**
 * Part F on a chapter's page (owner, Dec 13, 2026), each behind its own switch, off to start:
 *  - the production guide (chapter_production_guide): approved entries by kind; members of the chapter suggest; its
 *    Producers and the Super Admin approve or decline. An entry's area shows only to signed-in members of the chapter.
 *  - partner venues (chapter_venues): cards the Events Producer and the Super Admin keep.
 *  - the monthly meetup (chapter_meetup_rhythm): the rule, and the next dates the data service made into events, with
 *    who's going. The Events Producer and the Super Admin set it.
 *  - chapter vs chapter (chapter_challenges_vs): the chapter's entries, for its Challenge Producer to count or take out.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  GUIDE_KINDS, decideGuideEntry, getChapterGuide, getChapterMeetup, getChapterVenues, listChapterChallengeEntries, removeChapterMeetup,
  removeChapterVenue, removeGuideEntry, saveChapterVenue, setChapterMeetup, setEntryChapterCounted, suggestGuideEntry, venuesForSpace,
  type ChapterDetail, type ChapterVenue, type GuideEntryInput, type GuideKind, type MeetupRule,
} from '@/core/chapters';
import { fmtDate, fmtDateTime, fmtTime, useT } from '@/core/i18n';
import type { WriteResult } from '@/core/profile/schema';
import { Button, Card, ErrorList } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useChaptersKey } from './useChaptersKey';

const small = 'px-3 py-1 text-xs';
function useAct() {
  const qc = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  const act = async (go: () => Promise<WriteResult<unknown>>) => {
    setErrors([]);
    const r = await go();
    if (!r.ok) setErrors(r.errors);
    void qc.invalidateQueries({ queryKey: ['chapters'] });
    return r.ok;
  };
  return { errors, setErrors, act };
}

// The production guide ---------------------------------------------------------------------------------------------------

function SuggestDialog({ chapter, onClose }: { chapter: ChapterDetail; onClose: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const { errors, act } = useAct();
  const [d, setD] = useState<GuideEntryInput>({ kind: 'permits', name: '', link: '', area: '', note: '' });
  const set = (p: Partial<GuideEntryInput>) => setD({ ...d, ...p });
  return (
    <AdminDialog title={t('Guide.suggestTitle', { name: chapter.name })} description={t('Guide.suggestIntro')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => suggestGuideEntry(viewer, chapter.id, d))) onClose(); }}>
        <label className={labelClass}>{t('Guide.kind')}
          <select className={inputClass} value={d.kind} onChange={(e) => set({ kind: e.target.value as GuideKind })}>
            {GUIDE_KINDS.map((k) => <option key={k} value={k}>{t(`Guide.kinds.${k}`)}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('Guide.name')}<input className={inputClass} value={d.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className={labelClass}>{t('Guide.link')}<input className={inputClass} type="url" value={d.link} maxLength={500} /* i18n-ignore: example address */ placeholder="https://" onChange={(e) => set({ link: e.target.value })} /></label>
        <label className={labelClass}>{t('Guide.area')}
          <input className={inputClass} value={d.area} maxLength={120} onChange={(e) => set({ area: e.target.value })} />
          <span className="normal-case tracking-normal text-xs font-normal text-muted">{t('Guide.areaHint')}</span>
        </label>
        <label className={labelClass}>{t('Guide.note')}<textarea className={`${inputClass} min-h-20`} value={d.note} maxLength={600} onChange={(e) => set({ note: e.target.value })} /></label>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit">{t('Guide.send')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function ChapterGuidePanel({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const on = isModuleOn('chapter_production_guide');
  const { data } = useQuery({ queryKey: ['chapters', 'guide', chapter.id, ...key], queryFn: () => getChapterGuide(viewer, chapter.id), enabled: on });
  const { errors, act } = useAct();
  const [suggesting, setSuggesting] = useState(false);
  if (!on || !data) return null;
  const pending = data.entries.filter((e) => e.status === 'pending');
  const approved = data.entries.filter((e) => e.status === 'approved');
  return (
    <Card as="section" aria-labelledby="chapter-guide" className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="chapter-guide" className="font-display text-2xl">{t('Guide.title')}</h2>
        {data.canSuggest && <Button type="button" variant="secondary" className={small} onClick={() => setSuggesting(true)}>{t('Guide.suggest')}</Button>}
      </div>
      {approved.length === 0 && <p className="text-sm text-muted">{t('Guide.empty')}</p>}
      {GUIDE_KINDS.filter((k) => approved.some((e) => e.kind === k)).map((k) => (
        <div key={k} className="flex flex-col gap-2">
          <h3 className="label-caps text-tungsten">{t(`Guide.kinds.${k}`)}</h3>
          <ul className="grid gap-2 sm:grid-cols-2" aria-label={t(`Guide.kinds.${k}`)}>
            {approved.filter((e) => e.kind === k).map((e) => (
              <li key={e.id} className="flex min-w-0 flex-col gap-1 border border-line p-3 text-sm">
                <p className="break-words font-medium">{e.link ? <a href={e.link} target="_blank" rel="noopener noreferrer" className="hover:underline">{e.name}</a> : e.name}</p>
                {e.area && <p className="break-words text-muted">{e.area}</p>}
                {e.note && <p className="whitespace-pre-line break-words">{e.note}</p>}
                {data.canDecide && <Button type="button" variant="ghost" className={`${small} self-start`} aria-label={t('Guide.removeLabel', { name: e.name })} onClick={() => void act(() => removeGuideEntry(viewer, chapter.id, e.id))}>{t('Guide.remove')}</Button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!data.seesArea && approved.some((e) => e.area === null) && <p className="text-xs text-muted">{t('Guide.areaMembersOnly')}</p>}
      {pending.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">{data.canDecide ? t('Guide.queue') : t('Guide.yourPending')}</h3>
          <ul className="flex flex-col divide-y divide-line" aria-label={data.canDecide ? t('Guide.queue') : t('Guide.yourPending')}>
            {pending.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 py-2 text-sm">
                <p className="break-words"><span className="font-medium">{e.name}</span> <span className="text-muted">· {t(`Guide.kinds.${e.kind}`)}{e.suggestedByName ? ` · ${t('Guide.by', { name: e.suggestedByName })}` : ''}</span></p>
                {e.area && <p className="break-words text-muted">{e.area}</p>}
                {e.note && <p className="break-words">{e.note}</p>}
                {data.canDecide ? (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" className={small} aria-label={t('Guide.approveLabel', { name: e.name })} onClick={() => void act(() => decideGuideEntry(viewer, chapter.id, e.id, true))}>{t('Guide.approve')}</Button>
                    <Button type="button" variant="ghost" className={small} aria-label={t('Guide.declineLabel', { name: e.name })} onClick={() => void act(() => decideGuideEntry(viewer, chapter.id, e.id, false))}>{t('Guide.decline')}</Button>
                  </div>
                ) : <p className="text-xs text-muted">{t('Guide.waiting')}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && <ErrorList errors={errors} />}
      {suggesting && <SuggestDialog chapter={chapter} onClose={() => setSuggesting(false)} />}
    </Card>
  );
}

// Partner venues ---------------------------------------------------------------------------------------------------------

const NO_VENUE = { name: '', address: '', kind: '', notes: '', contactLink: '' };
function VenueDialog({ chapter, venue, onClose }: { chapter: ChapterDetail; venue: ChapterVenue | null; onClose: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const { errors, act } = useAct();
  const [d, setD] = useState(venue ?? { ...NO_VENUE });
  const field = (k: keyof typeof NO_VENUE, label: string, max: number) => (
    <label className={labelClass}>{label}<input className={inputClass} value={d[k]} maxLength={max} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></label>
  );
  return (
    <AdminDialog title={venue ? t('Venues.editTitle', { name: venue.name }) : t('Venues.addTitle', { name: chapter.name })} description={t('Venues.formIntro')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => saveChapterVenue(viewer, chapter.id, { ...d, ...(venue ? { id: venue.id } : {}) }))) onClose(); }}>
        {field('name', t('Venues.name'), 120)}
        {field('address', t('Venues.address'), 200)}
        {field('kind', t('Venues.kind'), 60)}
        <label className={labelClass}>{t('Venues.notes')}<textarea className={`${inputClass} min-h-20`} value={d.notes} maxLength={600} onChange={(e) => setD({ ...d, notes: e.target.value })} /></label>
        {field('contactLink', t('Venues.contactLink'), 500)}
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit">{t('save')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function ChapterVenuesPanel({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const on = isModuleOn('chapter_venues');
  const { data } = useQuery({ queryKey: ['chapters', 'venues', chapter.id, ...key], queryFn: () => getChapterVenues(viewer, chapter.id), enabled: on });
  const { errors, act } = useAct();
  const [editing, setEditing] = useState<{ venue: ChapterVenue | null } | null>(null);
  if (!on || !data || (data.venues.length === 0 && !data.canEdit)) return null;
  return (
    <Card as="section" aria-labelledby="chapter-venues" className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="chapter-venues" className="font-display text-2xl">{t('Venues.title')}</h2>
        {data.canEdit && <Button type="button" variant="secondary" className={small} onClick={() => setEditing({ venue: null })}>{t('Venues.add')}</Button>}
      </div>
      {data.venues.length === 0 && <p className="text-sm text-muted">{t('Venues.empty')}</p>}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('Venues.title')}>
        {data.venues.map((x) => (
          <li key={x.id} className="flex min-w-0 flex-col gap-1 border border-line p-3 text-sm">
            <p className="break-words font-medium">{x.name}{x.kind && <span className="font-normal text-muted"> · {x.kind}</span>}</p>
            {x.address && <p className="break-words text-muted">{x.address}</p>}
            {x.notes && <p className="whitespace-pre-line break-words">{x.notes}</p>}
            {x.contactLink && <a href={x.contactLink} className="self-start text-tungsten hover:underline" target="_blank" rel="noopener noreferrer">{t('Venues.contact')}</a>}
            {data.canEdit && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" variant="ghost" className={small} aria-label={t('Venues.editLabel', { name: x.name })} onClick={() => setEditing({ venue: x })}>{t('Venues.edit')}</Button>
                <Button type="button" variant="ghost" className={small} aria-label={t('Venues.removeLabel', { name: x.name })} onClick={() => void act(() => removeChapterVenue(viewer, chapter.id, x.id))}>{t('Venues.remove')}</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ErrorList errors={errors} />}
      {editing && <VenueDialog chapter={chapter} venue={editing.venue} onClose={() => setEditing(null)} />}
    </Card>
  );
}

// The monthly meetup -----------------------------------------------------------------------------------------------------

const WEEKS = [1, 2, 3, 4, -1] as const;
const weekdayName = (d: number) => fmtDate(new Date(Date.UTC(2023, 0, 1 + d)), { weekday: 'long', timeZone: 'UTC' });
const timeLabel = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return fmtTime(new Date(Date.UTC(2023, 0, 1, h, m)), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
};

function MeetupDialog({ chapter, rule, onClose }: { chapter: ChapterDetail; rule: MeetupRule | null; onClose: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const { errors, act } = useAct();
  const venuesOn = isModuleOn('chapter_venues');
  const { data: venues } = useQuery({ queryKey: ['chapters', 'venues', chapter.id, ...key], queryFn: () => getChapterVenues(viewer, chapter.id), enabled: venuesOn });
  const [d, setD] = useState<MeetupRule>(rule ?? { week: 1, weekday: 4, time: '19:00', title: t('Meetup.defaultTitle', { name: chapter.name }), venueId: null, location: '', active: true });
  const set = (p: Partial<MeetupRule>) => setD({ ...d, ...p });
  return (
    <AdminDialog title={t('Meetup.formTitle', { name: chapter.name })} description={t('Meetup.formIntro', { zone: chapter.timeZone })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => setChapterMeetup(viewer, chapter.id, d))) onClose(); }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>{t('Meetup.week')}
            <select className={inputClass} value={d.week} onChange={(e) => set({ week: Number(e.target.value) as MeetupRule['week'] })}>
              {WEEKS.map((w) => <option key={w} value={w}>{t(`Meetup.weeks.${w === -1 ? 'last' : w}`)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Meetup.weekday')}
            <select className={inputClass} value={d.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5, 6].map((w) => <option key={w} value={w}>{weekdayName(w)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Meetup.time')}<input className={inputClass} type="time" value={d.time} onChange={(e) => set({ time: e.target.value })} /></label>
        </div>
        <label className={labelClass}>{t('Meetup.titleLabel')}<input className={inputClass} value={d.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></label>
        {venues && venues.venues.length > 0 && (
          <label className={labelClass}>{t('Meetup.venue')}
            <select className={inputClass} value={d.venueId ?? ''} onChange={(e) => set({ venueId: e.target.value || null })}>
              <option value="">{t('Meetup.noVenue')}</option>
              {venues.venues.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        {!d.venueId && <label className={labelClass}>{t('Meetup.location')}<input className={inputClass} value={d.location} maxLength={200} onChange={(e) => set({ location: e.target.value })} /></label>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-tungsten" checked={d.active} onChange={(e) => set({ active: e.target.checked })} />
          {t('Meetup.active')}
        </label>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit">{t('save')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function ChapterMeetupPanel({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const on = isModuleOn('chapter_meetup_rhythm');
  const { data } = useQuery({ queryKey: ['chapters', 'meetup', chapter.id, ...key], queryFn: () => getChapterMeetup(viewer, chapter.id), enabled: on });
  const { errors, act } = useAct();
  const [editing, setEditing] = useState(false);
  if (!on || !data || (!data.rule && !data.canEdit)) return null;
  const r = data.rule;
  return (
    <Card as="section" aria-labelledby="chapter-meetup" className="flex flex-col gap-3 p-5">
      <h2 id="chapter-meetup" className="font-display text-2xl">{t('Meetup.title')}</h2>
      {r ? (
        <p className="break-words text-sm">
          <span className="font-medium">{r.title}</span>{' · '}
          {t('Meetup.when', { week: t(`Meetup.weeks.${r.week === -1 ? 'last' : r.week}`), weekday: weekdayName(r.weekday), time: timeLabel(r.time) })}
          {' · '}{r.location}{!r.active && <span className="text-muted"> · {t('Meetup.paused')}</span>}
        </p>
      ) : <p className="text-sm text-muted">{t('Meetup.none')}</p>}
      {data.upcoming.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-label={t('Meetup.next')}>
          {data.upcoming.map((u) => (
            <li key={u.eventId} className="break-words">
              <Link to={`/events/${u.eventId}`} className="text-tungsten hover:underline">{fmtDateTime(u.startsAt, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: chapter.timeZone })}</Link>
              <span className="text-muted"> · {t('Meetup.going', { count: u.going })}</span>
            </li>
          ))}
        </ul>
      )}
      {data.canEdit && !data.hasRoom && <p className="text-xs text-muted">{t('Meetup.needsRoom')}</p>}
      {data.canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" className={small} onClick={() => setEditing(true)}>{r ? t('Meetup.change') : t('Meetup.set')}</Button>
          {r && <Button type="button" variant="ghost" className={small} onClick={() => void act(() => removeChapterMeetup(viewer, chapter.id))}>{t('Meetup.remove')}</Button>}
        </div>
      )}
      {errors.length > 0 && <ErrorList errors={errors} />}
      {editing && <MeetupDialog chapter={chapter} rule={r} onClose={() => setEditing(false)} />}
    </Card>
  );
}

// Chapter vs chapter: the Challenge Producer's list -----------------------------------------------------------------------

export function ChapterVersusEntries({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const on = isModuleOn('chapter_challenges_vs') && Boolean(viewer.member);
  const { data = [] } = useQuery({ queryKey: ['chapters', 'versus', chapter.id, ...key], queryFn: () => listChapterChallengeEntries(viewer, chapter.id), enabled: on });
  const { errors, act } = useAct();
  if (!on || data.length === 0) return null;
  return (
    <Card as="section" aria-labelledby="chapter-versus" className="flex flex-col gap-3 p-5">
      <h2 id="chapter-versus" className="font-display text-2xl">{t('Versus.entriesTitle')}</h2>
      <p className="text-sm text-muted">{t('Versus.entriesIntro')}</p>
      <ul className="flex flex-col divide-y divide-line" aria-label={t('Versus.entriesTitle')}>
        {data.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 break-words">
              <Link to={`/challenges`} className="font-medium hover:underline">{e.challengeTitle}</Link> · {e.title} · {e.entrantName}
              {!e.counted && <span className="text-muted"> · {t('Versus.notCounted')}</span>}
            </span>
            <Button type="button" variant="ghost" className={small}
              aria-label={t(e.counted ? 'Versus.takeOutLabel' : 'Versus.countLabel', { title: e.title })}
              onClick={() => void act(() => setEntryChapterCounted(viewer, e.id, !e.counted))}>
              {t(e.counted ? 'Versus.takeOut' : 'Versus.count')}
            </Button>
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </Card>
  );
}

// The event form: pick a partner venue -----------------------------------------------------------------------------------

/**
 * In the event form, for a chapter's Room: the chapter's partner venues, offered to the people who keep them (its Events
 * Producer and the Super Admin). Picking one fills the event's location; nothing else about the event changes.
 */
export function VenuePicker({ spaceId, onPick }: { spaceId: string; onPick: (location: string) => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const on = isModuleOn('chapter_venues') && Boolean(spaceId) && Boolean(viewer.member);
  const { data = [] } = useQuery({ queryKey: ['chapters', 'space-venues', spaceId, viewer.member?.id ?? null], queryFn: () => venuesForSpace(viewer, spaceId), enabled: on });
  if (!on || data.length === 0) return null;
  return (
    <label className={labelClass}>{t('Venues.pick')}
      <select className={inputClass} value="" onChange={(e) => {
        const x = data.find((v) => v.id === e.target.value);
        if (x) onPick([x.name, x.address].filter(Boolean).join(', '));
      }}>
        <option value="">{t('Venues.pickNone')}</option>
        {data.map((x) => <option key={x.id} value={x.id}>{x.name}{x.address ? ` · ${x.address}` : ''}</option>)}
      </select>
    </label>
  );
}
