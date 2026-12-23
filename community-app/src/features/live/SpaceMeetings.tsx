import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { meetingAccess, scheduleMeeting, spaceMeetings, type Meeting } from '@/core/live';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, t as tr, useT } from '@/core/i18n';
import { Button, Card } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { LiveDot } from './LiveParts';
import { MeetingRecordings } from './MeetingRecordings';

export const meetingWhen = (m: Pick<Meeting, 'status' | 'startsAt'>) => m.status === 'live'
  ? tr('live:SpaceMeetings.onNow')
  : fmtDateTime(m.startsAt, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Meetings in a Space (group video, Joey 2026-11-14): what's on and coming up, and "Start a meeting" for hosts. */
export function SpaceMeetings({ spaceId, spaceName }: { spaceId: string; spaceName: string }) {
  const { viewer, account } = useViewer();
  const { t } = useT('live');
  const version = useSession((s) => s.storeVersion);
  const [scheduling, setScheduling] = useState(false);
  const headingId = useId();
  const enabled = Boolean(viewer.member) && !viewer.member?.isAi && isModuleOn('live');
  const { data: access } = useQuery({ queryKey: ['meeting-access', spaceId, account.id, version], queryFn: () => meetingAccess(viewer, spaceId), enabled, placeholderData: keepPreviousData });
  const { data: meetings = [] } = useQuery({ queryKey: ['space-meetings', spaceId, account.id, version], queryFn: () => spaceMeetings(viewer, spaceId), enabled: enabled && Boolean(access?.meetingsOn), refetchInterval: 30_000 });
  if (!enabled || !access?.meetingsOn) return null;
  if (!meetings.length && !access.canHost) return <MeetingRecordings spaceId={spaceId} />;
  return (
    <>
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-display text-2xl">{t('SpaceMeetings.heading')}</h2>
        {access.canHost && <Button type="button" variant="secondary" className="px-3 py-2 text-xs" onClick={() => setScheduling(true)}>{t('SpaceMeetings.start')}</Button>}
      </div>
      {meetings.length === 0 && <p className="text-sm text-muted">{t('SpaceMeetings.empty')}</p>}
      <ul className="flex flex-col gap-2">
        {meetings.map((m) => (
          <li key={m.id} className="text-sm">
            <Link to={`/meetings/${m.id}`} className="font-medium hover:text-tungsten">{m.title}</Link>
            <span className="block text-xs text-muted">
              {m.status === 'live' ? <span className="inline-flex items-center gap-1.5"><LiveDot />{t('SpaceMeetings.onNow')} · {t('SpaceMeetings.inMeeting', { n: m.inCall, cap: access.participantCap })}</span> : meetingWhen(m)}
              {m.host && ` · ${t('SpaceMeetings.hostedBy', { name: m.host.displayName })}`}
            </span>
          </li>
        ))}
      </ul>
      {scheduling && <ScheduleMeetingDialog spaceId={spaceId} spaceName={spaceName} cap={access.participantCap} onClose={() => setScheduling(false)} />}
    </Card>
    <MeetingRecordings spaceId={spaceId} />
    </>
  );
}

function ScheduleMeetingDialog({ spaceId, spaceName, cap, onClose }: { spaceId: string; spaceName: string; cap: number; onClose: () => void }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const { t } = useT('live');
  const ids = { title: useId(), about: useId(), when: useId(), at: useId() };
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [later, setLater] = useState(false);
  const [at, setAt] = useState('');
  const go = useAdminMutation(
    () => scheduleMeeting(viewer, { spaceId, title, description, startsAt: later ? (at ? new Date(at).toISOString() : 'not a time') : null }),
    (id) => { onClose(); navigate(`/meetings/${id}`); },
  );
  return (
    <AdminDialog title={t('ScheduleMeetingDialog.title', { space: spaceName })} description={t('ScheduleMeetingDialog.description', { count: cap })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); go.run(undefined); }}>
        <label htmlFor={ids.title} className={labelClass}>{t('GoLiveDialog.sessionTitle')}<input id={ids.title} className={inputClass} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
        <label htmlFor={ids.about} className={labelClass}>{t('GoLiveDialog.about')}<textarea id={ids.about} className={inputClass} rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>{t('ScheduleMeetingDialog.when')}</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.when} checked={!later} onChange={() => setLater(false)} /> {t('ScheduleMeetingDialog.now')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.when} checked={later} onChange={() => setLater(true)} /> {t('ScheduleMeetingDialog.later')}</label>
          {later && <label htmlFor={ids.at} className={labelClass}>{t('ScheduleMeetingDialog.dateTime')}<input id={ids.at} type="datetime-local" className={inputClass} value={at} onChange={(e) => setAt(e.target.value)} /></label>}
        </fieldset>
        <Errors errors={go.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={go.pending}>{later ? t('ScheduleMeetingDialog.schedule') : t('Scheduled.start')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
