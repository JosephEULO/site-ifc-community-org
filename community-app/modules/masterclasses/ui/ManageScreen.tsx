import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, PageHeader, Skeleton, canModerate, fmtDateTime, moduleNamespace, useT, useViewer } from '@/core/public';
import { listEvents, saveMasterclass, unmarkMasterclass, type ManagedEvent } from '../client/api';

const field = 'w-full border border-line bg-surface-2 px-3 py-2 text-sm';
export interface ManageApi { listEvents: typeof listEvents; saveMasterclass: typeof saveMasterclass; unmarkMasterclass: typeof unmarkMasterclass }
const API: ManageApi = { listEvents, saveMasterclass, unmarkMasterclass };

/** Masterclasses › Manage (moderators and the Super Admin): make an event a masterclass, name its instructor, add the recording. */
export default function ManageScreen({ api = API }: { api?: ManageApi }) {
  const { t } = useT(moduleNamespace('masterclasses'));
  const { viewer } = useViewer();
  const team = canModerate(viewer);
  const [events, setEvents] = useState<ManagedEvent[] | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const reload = useCallback(() => api.listEvents().then((r) => setEvents(r.ok ? r.value.events : null), () => setEvents(null)), [api]);
  useEffect(() => { if (team) void reload(); }, [reload, team]);
  if (!team) return <EmptyState page title={t('manage.title')}>{t('manage.teamOnly')}</EmptyState>;

  return (
    <>
      <PageHeader title={t('manage.title')}>{t('manage.intro')}</PageHeader>
      {note && <p role="status" className="mb-4 text-sm">{note}</p>}
      {events === undefined && <Skeleton className="h-40" />}
      {events === null && <p role="alert">{t('list.failed')}</p>}
      {events?.length === 0 && <EmptyState title={t('manage.noEvents')} />}
      <ul className="flex flex-col gap-3">
        {events?.map((e) => (
          <Card as="li" key={e.eventId} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="label-caps text-xs text-tungsten">{e.isMasterclass ? t('list.badge') : t('manage.plainEvent')}{e.inRoom ? ` · ${t('manage.inRoom')}` : ''}</p>
                <h2 className="text-lg font-medium">{e.title}</h2>
                <p className="text-xs text-muted">{fmtDateTime(e.startsAt)}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setOpen(open === e.eventId ? null : e.eventId)}>{e.isMasterclass ? t('manage.edit') : t('manage.make')}</Button>
                {e.isMasterclass && <Button size="sm" variant="danger" onClick={async () => { const r = await api.unmarkMasterclass(e.eventId); setNote(r.ok ? t('manage.saved') : t('manage.failed', { reason: r.error.errors.join(' ') })); await reload(); }}>{t('manage.unmark')}</Button>}
              </div>
            </div>
            {open === e.eventId && <Editor event={e} api={api} onDone={async (msg) => { setNote(msg); setOpen(null); await reload(); }} />}
          </Card>
        ))}
      </ul>
    </>
  );
}

function Editor({ event, api, onDone }: { event: ManagedEvent; api: ManageApi; onDone: (msg: string) => void }) {
  const { t } = useT(moduleNamespace('masterclasses'));
  const [handle, setHandle] = useState('');
  const [name, setName] = useState(event.instructorName);
  const [bio, setBio] = useState(event.instructorBio);
  const [url, setUrl] = useState(event.recordingUrl ?? '');
  const [plusOnly, setPlusOnly] = useState(event.plusOnly);
  const save = async () => {
    const r = await api.saveMasterclass(event.eventId, {
      ...(handle.trim() ? { instructorHandle: handle.trim() } : event.instructorProfileId ? { instructorProfileId: event.instructorProfileId } : {}),
      instructorName: name, instructorBio: bio, recordingUrl: url.trim() || null, plusOnly,
    });
    onDone(r.ok ? t('manage.saved') : t('manage.failed', { reason: r.error.errors.join(' ') }));
  };
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      {event.instructorMemberName && <p className="text-sm">{t('manage.currentMember', { name: event.instructorMemberName })}</p>}
      <label className="text-sm">{t('manage.handle')}<input className={field} value={handle} onChange={(e) => setHandle(e.target.value)} /></label>
      <label className="text-sm">{t('manage.guestName')}<input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
      <label className="text-sm">{t('manage.bio')}<textarea className={field} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={600} rows={2} /></label>
      <label className="text-sm">{t('manage.recording')}<input className={field} value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={plusOnly} onChange={(e) => setPlusOnly(e.target.checked)} />{t('manage.plusOnly')}</label>
      <div><Button onClick={save}>{t('manage.save')}</Button></div>
    </div>
  );
}
