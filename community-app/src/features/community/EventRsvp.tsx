import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getAttendance, getRegistration, googleCalendarUrl, icsHref, setEventRegistration, setRsvp, type Attendance } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent } from '@/core/types';
import { Avatar, Button, fieldLabelClass, inputClass, Switch } from '@/design-system';
import { fmtDate, t, useT } from '@/core/i18n';

const pageUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}/events` : undefined);

function headline(a: Attendance): string {
  const parts = [t('community:EventRsvp.going', { count: a.going })];
  if (a.capacity != null) parts[0] = t('community:EventRsvp.placesTaken', { going: a.going, capacity: a.capacity });
  if (a.interested) parts.push(t('community:EventRsvp.interestedCount', { count: a.interested }));
  if (a.waitlist) parts.push(t('community:EventRsvp.waitlistCount', { count: a.waitlist }));
  return parts.join(' · ');
}

/** The attendance query's key, so other parts of the event page read the same data. */
export const attendanceKey = (eventId: string, memberId: string | undefined) => ['attendance', eventId, memberId] as const;

/**
 * RSVP state and actions for one event. Shared by the RSVP row below and the cinematic event page's RSVP card
 * (cinematic_event_page), so both follow the same rules for sign-ups, places and the waitlist.
 */
export function useEventRsvp(event: CommunityEvent) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const key = attendanceKey(event.id, viewer.member?.id);
  const { data: a } = useQuery({ queryKey: key, queryFn: () => getAttendance(viewer, event.id) });
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const rsvp = useMutation({
    mutationFn: (wanted: 'going' | 'interested' | null) => setRsvp(viewer, event.id, wanted),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('failed'));
      setError(null);
      setAnnounce(r.value === 'waitlist' ? t('EventRsvp.announceWaitlist') : r.value === 'going' ? t('EventRsvp.announceGoing') : r.value === 'interested' ? t('EventRsvp.announceInterested') : t('EventRsvp.announceCancelled'));
      void qc.invalidateQueries({ queryKey: ['attendance', event.id] }); void qc.invalidateQueries({ queryKey: ['event-directory'] });
    },
  });
  const past = Date.parse(event.startsAt) < Date.now() - 43_200_000;
  const cancelled = event.status === 'cancelled';
  const closed = !!a?.registrationClosesAt && Date.parse(a.registrationClosesAt) < Date.now();
  const full = !!a && a.capacity != null && a.going >= a.capacity;
  const goingLabel = a?.registrationRequired ? (full ? t('EventRsvp.joinWaitlist') : t('EventRsvp.signUp')) : full ? t('EventRsvp.joinWaitlist') : t('EventRsvp.goingButton');
  const isMember = Boolean(viewer.member);
  const canAct = isMember && !past && !cancelled;
  return { a, rsvp, error, announce, past, cancelled, closed, full, goingLabel, canAct, isMember };
}

/** The "3 going · 2 interested" line. */
export const attendanceHeadline = headline;

/** RSVP, sign-up and add-to-calendar for one event (milestone 8). */
export function EventRsvp({ event }: { event: CommunityEvent }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const { a, rsvp, error, announce, past, cancelled, closed, goingLabel, canAct } = useEventRsvp(event);
  if (!a) return null;
  return (
    <div className="mt-4 border-t border-line pt-4">
      <p className="text-sm text-muted">{headline(a)}{a.registrationRequired && <span> · {a.registrationClosesAt ? t('EventRsvp.signUpNeededCloses', { date: fmtDate(a.registrationClosesAt, { month: 'short', day: 'numeric' }) }) : t('EventRsvp.signUpNeeded')}</span>}</p>
      {a.goingPeople && a.goingPeople.length > 0 && (
        <ul aria-label={t('EventRsvp.somePeopleGoing')} className="mt-2 flex -space-x-2">
          {a.goingPeople.map((m) => <li key={m.id}><Link to={`/members/${m.handle}`} title={m.displayName}><Avatar member={m} size="sm" className="ring-2 ring-surface" /><span className="sr-only">{m.displayName}</span></Link></li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canAct && a.mine === null && !(a.registrationRequired && closed) && (
          <>
            <Button type="button" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>{goingLabel}<span className="sr-only">: {event.title}</span></Button>
            {!a.registrationRequired && <Button type="button" variant="secondary" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('interested')}>{t('EventRsvp.interested')}<span className="sr-only">: {event.title}</span></Button>}
          </>
        )}
        {canAct && a.mine !== null && (
          <>
            <span className="text-sm font-semibold text-tungsten">{a.mine === 'going' ? (a.registrationRequired ? t('EventRsvp.youreSignedUp') : t('EventRsvp.youreGoing')) : a.mine === 'waitlist' ? t('EventRsvp.youreOnWaitlist') : t('EventRsvp.youreInterested')}</span>
            {a.mine === 'interested' && <Button type="button" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>{goingLabel}</Button>}
            <Button type="button" variant="ghost" className="px-3 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate(null)}>{a.mine === 'waitlist' ? t('EventRsvp.leaveWaitlist') : t('EventRsvp.cancelRsvp')}<span className="sr-only">: {event.title}</span></Button>
          </>
        )}
        {!viewer.member && !past && <Link to="/join" className="text-sm text-tungsten hover:underline">{t('EventRsvp.joinToRsvp')}</Link>}
        {canAct && a.registrationRequired && closed && a.mine === null && <span className="text-sm text-muted">{t('EventRsvp.signUpsClosed')}</span>}
        {!past && !cancelled && (
          <span className="ms-auto flex flex-wrap gap-3 text-xs">
            <a href={icsHref(event, pageUrl())} download={`${event.title.replace(/[^\w -]/g, '')}.ics`} className="text-muted hover:text-text">{t('EventRsvp.addToCalendar')}<span className="sr-only">: {event.title}</span></a>
            <a href={googleCalendarUrl(event)} target="_blank" rel="noreferrer noopener" className="text-muted hover:text-text">{t('EventRsvp.googleCalendar')}<span className="sr-only">{t('EventRsvp.srNewTab', { title: event.title })}</span></a>
          </span>
        )}
      </div>
      <p aria-live="polite" className="mt-1 text-xs text-muted">{announce}</p>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** For the event's organisers: places and sign-ups. */
export function RegistrationSettings({ event, onDone }: { event: CommunityEvent; onDone?: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { data: reg } = useQuery({ queryKey: ['registration', event.id], queryFn: () => getRegistration(event.id) });
  const [capacity, setCapacity] = useState<string | null>(null);
  const [required, setRequired] = useState<boolean | null>(null);
  const [closes, setCloses] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => setEventRegistration(viewer, event.id, {
      capacity: (capacity ?? (reg?.capacity?.toString() ?? '')).trim() === '' ? null : Number(capacity ?? reg?.capacity),
      registrationRequired: required ?? reg?.registrationRequired ?? false,
      registrationClosesAt: (closes ?? reg?.registrationClosesAt?.slice(0, 16) ?? '') ? new Date(closes ?? reg!.registrationClosesAt!).toISOString() : null,
    }),
    onSuccess: (r) => {
      setMsg(r.ok ? { ok: true, text: t('RegistrationSettings.saved') } : { ok: false, text: r.errors[0] ?? t('failed') });
      if (r.ok) { void qc.invalidateQueries({ queryKey: ['registration', event.id] }); void qc.invalidateQueries({ queryKey: ['attendance', event.id] }); onDone?.(); }
    },
  });
  if (!reg) return null;
  return (
    <form aria-label={t('RegistrationSettings.formLabel', { title: event.title })} className="mt-3 flex flex-col gap-3 border border-line p-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="label-caps text-muted">{t('RegistrationSettings.heading')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldLabelClass}>{t('RegistrationSettings.places')}
          <input type="number" min={1} max={10000} value={capacity ?? reg.capacity ?? ''} onChange={(e) => setCapacity(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <label className={fieldLabelClass}>{t('RegistrationSettings.closes')}
          <input type="datetime-local" value={closes ?? (reg.registrationClosesAt ? reg.registrationClosesAt.slice(0, 16) : '')} onChange={(e) => setCloses(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0 break-words">{t('RegistrationSettings.needsSignUpText')}</span>
        <Switch label={t('RegistrationSettings.needsSignUp')} checked={required ?? reg.registrationRequired} onChange={setRequired} />
      </div>
      <div className="flex items-center justify-between gap-3">
        {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : <span />}
        <Button type="submit" variant="secondary" className="px-4 py-2" disabled={save.isPending}>{t('RegistrationSettings.savePlaces')}</Button>
      </div>
    </form>
  );
}
