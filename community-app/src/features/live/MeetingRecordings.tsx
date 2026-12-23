import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, fmtNumber, useT } from '@/core/i18n';
import { allRecordings, deleteRecording, myRecordings, recordingLink, type MeetingRecording } from '@/core/live/recordings';
import { Button, Card } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { ConfirmDialog } from '@/features/admin/invitations/ConfirmDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/**
 * Meeting recordings (REC-001), for the people who may watch them: the host and whoever was in the meeting while it was
 * recorded. `admin` is the Super Admin's list instead: which exist, with a way to delete them and none to watch them.
 */
export function MeetingRecordings({ meetingId, spaceId, admin = false }: { meetingId?: string; spaceId?: string; admin?: boolean }) {
  const { account, viewer } = useViewer();
  const { t } = useT('live');
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const on = isModuleOn('meeting_recording');
  const { data = [] } = useQuery({ queryKey: ['meeting-recordings', admin, account.id, version], queryFn: () => (admin ? allRecordings() : myRecordings()), enabled: Boolean(viewer.member) && (on || admin) });
  const rows = data.filter((r) => (!meetingId || r.meetingId === meetingId) && (!spaceId || r.spaceId === spaceId));
  if (!rows.length && !(admin && on)) return null;
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-3 p-4">
      <h2 id={headingId} className="font-display text-2xl">{t('Recording.heading')}</h2>
      <p className="max-w-2xl text-sm text-muted">{admin ? t('Recording.adminHelp') : t('Recording.listHelp')}</p>
      {!rows.length && <p className="text-sm">{t('Recording.none')}</p>}
      <ul className="flex flex-col divide-y divide-line">{rows.map((r) => <Row key={r.id} r={r} admin={admin} />)}</ul>
    </Card>
  );
}

function Row({ r, admin }: { r: MeetingRecording; admin: boolean }) {
  const { t } = useT('live');
  const qc = useQueryClient();
  const [src, setSrc] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string[]>([]);
  const remove = useAdminMutation(() => deleteRecording(r.id), () => { setAsking(false); void qc.invalidateQueries({ queryKey: ['meeting-recordings'] }); });
  const minutes = r.endedAt ? Math.max(1, Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 60_000)) : null;
  const facts = [
    fmtDateTime(r.startedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    minutes !== null && t('Recording.minutes', { count: minutes }),
    t('SpaceMeetings.hostedBy', { name: r.host }),
    admin && t('Recording.size', { n: fmtNumber(r.bytes / 1048576, { maximumFractionDigits: 0 }) }),
    r.expiresAt ? t('Recording.goesOn', { date: fmtDateTime(r.expiresAt, { month: 'short', day: 'numeric' }) }) : t('Recording.notReady'),
  ].filter(Boolean);

  async function open(download: boolean) {
    setError([]);
    const link = r.path ? await recordingLink(r.path, download ? `${r.title.replace(/[^\p{L}\p{N} ]+/gu, '').trim() || 'meeting'}.${r.path.split('.').pop()}` : undefined) : null;
    if (!link) { setError([t('Recording.cantOpen')]); return; }
    if (download) window.location.assign(link); else setSrc(link);
  }

  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{r.title}</p><p className="text-xs text-muted">{facts.join(' · ')}</p></div>
        <div className="flex flex-wrap gap-2">
          {r.path && !src && <Button type="button" variant="secondary" onClick={() => void open(false)} aria-label={t('Recording.watchOne', { title: r.title })}>{t('Recording.watch')}</Button>}
          {r.path && <Button type="button" variant="ghost" onClick={() => void open(true)} aria-label={t('Recording.saveOne', { title: r.title })}>{t('Recording.save')}</Button>}
          {(r.mine || admin) && <Button type="button" variant="ghost" onClick={() => setAsking(true)} aria-label={t('Recording.deleteOne', { title: r.title })}>{t('Recording.delete')}</Button>}
        </div>
      </div>
      {src && <video src={src} controls autoPlay playsInline aria-label={r.title} className="aspect-video w-full max-w-3xl bg-black" onError={() => { setSrc(null); setError([t('Recording.cantPlay')]); }} />}
      <Errors errors={error} />
      {asking && (
        <ConfirmDialog title={t('Recording.deleteTitle')} description={t('Recording.deleteHelp', { title: r.title })} confirm={t('Recording.delete')} cancel={t('common:cancel')} danger busy={remove.pending} onConfirm={() => remove.run(undefined)} onClose={() => setAsking(false)}>
          <Errors errors={remove.errors} />
        </ConfirmDialog>
      )}
    </li>
  );
}
