/**
 * The Studio "Register" button: the same RSVP and sign-up the classic event card uses (setRsvp), in one compact control.
 * Visitors are sent to join; past and cancelled events get no button. The full RSVP panel (Interested, add to
 * calendar, who's going) stays on the event's own page.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { getAttendance, setRsvp } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent } from '@/core/types';
import { Icon } from '@/design-system';
import { goldButton, smallOutline } from '../kit';
import { isPast } from './eventFilters';
import { useT } from '@/core/i18n';

export function RegisterButton({ event, variant = 'outline', label, className }: {
  event: CommunityEvent; variant?: 'gold' | 'outline'; label?: string; className?: string;
}) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { t } = useT('studioEvents');
  const { data: a } = useQuery({ queryKey: ['attendance', event.id, viewer.member?.id], queryFn: () => getAttendance(viewer, event.id) });
  const [announce, setAnnounce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rsvp = useMutation({
    mutationFn: (wanted: 'going' | null) => setRsvp(viewer, event.id, wanted),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('Register.failed'));
      setError(null);
      setAnnounce(r.value === 'waitlist' ? t('Register.waitlisted') : r.value === 'going' ? t('Register.registered', { title: event.title }) : t('Register.cancelled'));
      void qc.invalidateQueries({ queryKey: ['attendance', event.id] });
      void qc.invalidateQueries({ queryKey: ['event-directory'] });
    },
  });
  const cls = clsx(variant === 'gold' ? goldButton : smallOutline, className);
  const arrow = <Icon name="arrow" className={variant === 'gold' ? 'size-4' : 'size-3.5'} />;
  const name = <span className="sr-only">: {event.title}</span>;

  if (isPast(event) || event.status === 'cancelled' || (event.approval ?? 'approved') !== 'approved') return null;
  if (!viewer.member) return <Link to="/join" className={cls}>{t('Register.join')}{name} {arrow}</Link>;
  if (!a) return null;

  const closed = !!a.registrationClosesAt && Date.parse(a.registrationClosesAt) < Date.now();
  const full = a.capacity != null && a.going >= a.capacity;
  const live = <span aria-live="polite" className="sr-only">{announce}</span>;
  const err = error && <span role="alert" className="text-xs text-danger">{error}</span>;

  if (a.mine === 'going' || a.mine === 'waitlist') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-tungsten">{a.mine === 'waitlist' ? t('Register.onWaitlist') : a.registrationRequired ? t('Register.signedUp') : t('Register.going')}</span>
        <button type="button" className="text-xs text-muted underline-offset-4 hover:text-text hover:underline" disabled={rsvp.isPending} onClick={() => rsvp.mutate(null)}>
          {a.mine === 'waitlist' ? t('Register.leave') : t('Register.cancel')}{name}
        </button>
        {live}{err}
      </span>
    );
  }
  if (a.registrationRequired && closed) return <span className="text-sm text-muted">{t('Register.closed')}{live}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className={cls} disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>
        {full ? t('Register.joinWaitlist') : label ?? t('Register.register')}{name} {arrow}
      </button>
      {live}{err}
    </span>
  );
}
