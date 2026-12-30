/**
 * The uploaded self-tapes on one casting call (self_tape_upload), for the call's poster (and the Super Admin): who uploaded,
 * when, and a player for each. The rest of each application (note, status, review) stays on the call's own page.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, Card, EmptyState, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { tapeApi, type CallTape, type TapeApi } from '../client/api';
import { Guest, TapePlayer, megabytes } from './Screen';

const NS = moduleNamespace('self_tape_upload');

export default function CallTapes({ api = tapeApi }: { api?: TapeApi }) {
  const { t } = useT(NS);
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [rows, setRows] = useState<CallTape[] | null | undefined>(undefined);
  const load = useCallback(async () => setRows(await api.forCall(id)), [api, id]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);
  const header = (
    <PageHeader eyebrow={t('eyebrow')} title={t('call.title')}>
      {t('call.intro')} <Link to={`/casting/${id}`} className="text-tungsten hover:underline">{t('call.back')}</Link>
    </PageHeader>
  );
  if (!signedIn) return <>{header}<Guest ns={NS} /></>;
  if (rows === undefined) return <>{header}<Skeleton className="h-48" /></>;
  if (rows === null) return <>{header}<EmptyState title={t('call.loadFailed')} action={<Button variant="secondary" className="min-h-11" onClick={() => { setRows(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState></>;
  if (!rows.length) return <>{header}<EmptyState title={t('call.none')}>{t('call.noneBody')}</EmptyState></>;
  return (
    <>
      {header}
      <ul className="space-y-4">
        {rows.map((r) => (
          <Card as="li" key={r.application_id} className="p-4">
            <h2 className="font-display text-xl">{r.applicant.name}</h2>
            <p className="text-sm text-muted">{t('uploaded', { date: fmtDate(r.uploaded_at, { month: 'short', day: 'numeric' }), mb: megabytes(r.size_bytes) })}</p>
            <div className="mt-2"><TapePlayer applicationId={r.application_id} api={api} label={t('call.tapeBy', { name: r.applicant.name })} /></div>
          </Card>
        ))}
      </ul>
    </>
  );
}
