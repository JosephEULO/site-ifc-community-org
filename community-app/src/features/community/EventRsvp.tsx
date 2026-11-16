import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getAttendance, getRegistration, googleCalendarUrl, icsHref, setEventRegistration, setRsvp, type Attendance } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent } from '@/core/types';
import { Avatar, Button, fieldLabelClass, inputClass, Switch } from '@/design-system';

const pageUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}/events` : undefined);

function headline(a: Attendance): string {
  const parts = [`${a.going} going`];
  if (a.capacity != null) parts[0] = `${a.going} of ${a.capacity} places taken`;
  if (a.interested) parts.push(`${a.interested} interested`);
  if (a.waitlist) parts.push(`${a.waitlist} on the waitlist`);
  return parts.join(' · ');
}

/** RSVP, sign-up and add-to-calendar for one event (milestone 8). */
export function EventRsvp({ event }: { event: CommunityEvent }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const key = ['attendance', event.id, viewer.member?.id];
  const { data: a } = useQuery({ queryKey: key, queryFn: () => getAttendance(viewer, event.id) });
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const rsvp = useMutation({
    mutationFn: (wanted: 'going' | 'interested' | null) => setRsvp(viewer, event.id, wanted),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.errors[0] ?? 'That didn’t work.');
      setError(null);
      setAnnounce(r.value === 'waitlist' ? 'It’s full, so you’re on the waitlist. We’ll tell you if a place opens.' : r.value === 'going' ? 'You’re going.' : r.value === 'interested' ? 'Marked as interested.' : 'RSVP cancelled.');
      void qc.invalidateQueries({ queryKey: ['attendance', event.id] }); void qc.invalidateQueries({ queryKey: ['event-directory'] });
    },
  });
  if (!a) return null;
  const past = Date.parse(event.startsAt) < Date.now() - 43_200_000;
  const cancelled = event.status === 'cancelled';
  const closed = !!a.registrationClosesAt && Date.parse(a.registrationClosesAt) < Date.now();
  const full = a.capacity != null && a.going >= a.capacity;
  const goingLabel = a.registrationRequired ? (full ? 'Join the waitlist' : 'Sign up') : full ? 'Join the waitlist' : 'Going';
  const canAct = Boolean(viewer.member) && !past && !cancelled;
  return (
    <div className="mt-4 border-t border-line pt-4">
      <p className="text-sm text-muted">{headline(a)}{a.registrationRequired && <span> · Sign-up needed{a.registrationClosesAt ? `, closes ${new Date(a.registrationClosesAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}</span>}</p>
      {a.goingPeople && a.goingPeople.length > 0 && (
        <ul aria-label="Some of the people going" className="mt-2 flex -space-x-2">
          {a.goingPeople.map((m) => <li key={m.id}><Link to={`/members/${m.handle}`} title={m.displayName}><Avatar member={m} size="sm" className="ring-2 ring-surface" /><span className="sr-only">{m.displayName}</span></Link></li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canAct && a.mine === null && !(a.registrationRequired && closed) && (
          <>
            <Button type="button" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>{goingLabel}<span className="sr-only">: {event.title}</span></Button>
            {!a.registrationRequired && <Button type="button" variant="secondary" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('interested')}>Interested<span className="sr-only">: {event.title}</span></Button>}
          </>
        )}
        {canAct && a.mine !== null && (
          <>
            <span className="text-sm font-semibold text-tungsten">{a.mine === 'going' ? (a.registrationRequired ? 'You’re signed up' : 'You’re going') : a.mine === 'waitlist' ? 'You’re on the waitlist' : 'You’re interested'}</span>
            {a.mine === 'interested' && <Button type="button" className="px-4 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>{goingLabel}</Button>}
            <Button type="button" variant="ghost" className="px-3 py-2" disabled={rsvp.isPending} onClick={() => rsvp.mutate(null)}>{a.mine === 'waitlist' ? 'Leave the waitlist' : 'Cancel RSVP'}<span className="sr-only">: {event.title}</span></Button>
          </>
        )}
        {!viewer.member && !past && <Link to="/join" className="text-sm text-tungsten hover:underline">Join to RSVP</Link>}
        {canAct && a.registrationRequired && closed && a.mine === null && <span className="text-sm text-muted">Sign-ups have closed.</span>}
        {!past && !cancelled && (
          <span className="ml-auto flex flex-wrap gap-3 text-xs">
            <a href={icsHref(event, pageUrl())} download={`${event.title.replace(/[^\w -]/g, '')}.ics`} className="text-muted hover:text-text">Add to calendar (.ics)<span className="sr-only">: {event.title}</span></a>
            <a href={googleCalendarUrl(event)} target="_blank" rel="noreferrer noopener" className="text-muted hover:text-text">Google Calendar<span className="sr-only">: {event.title} (opens in a new tab)</span></a>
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
      setMsg(r.ok ? { ok: true, text: 'Saved. If places opened up, the waitlist moved up.' } : { ok: false, text: r.errors[0] ?? 'That didn’t work.' });
      if (r.ok) { void qc.invalidateQueries({ queryKey: ['registration', event.id] }); void qc.invalidateQueries({ queryKey: ['attendance', event.id] }); onDone?.(); }
    },
  });
  if (!reg) return null;
  return (
    <form aria-label={`Places and sign-ups for ${event.title}`} className="mt-3 flex flex-col gap-3 border border-line p-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="label-caps text-muted">Places and sign-ups</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldLabelClass}>Places (blank for no limit)
          <input type="number" min={1} max={10000} value={capacity ?? reg.capacity ?? ''} onChange={(e) => setCapacity(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <label className={fieldLabelClass}>Sign-ups close
          <input type="datetime-local" value={closes ?? (reg.registrationClosesAt ? reg.registrationClosesAt.slice(0, 16) : '')} onChange={(e) => setCloses(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>Needs a sign-up (a workshop): no “Interested”</span>
        <Switch label="Needs a sign-up" checked={required ?? reg.registrationRequired} onChange={setRequired} />
      </div>
      <div className="flex items-center justify-between gap-3">
        {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : <span />}
        <Button type="submit" variant="secondary" className="px-4 py-2" disabled={save.isPending}>Save places</Button>
      </div>
    </form>
  );
}
