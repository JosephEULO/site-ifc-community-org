import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, Card, EmptyState, PageHeader, Skeleton, fmtDate, fmtDateTime, moduleNamespace, useT } from '@/core/public';
import { checkIn, endPair, getThread, postMessage, reportPair, type Thread } from '../client/api';

const field = 'w-full border border-line bg-surface-2 px-3 py-2 text-sm';
export interface PairApi { getThread: typeof getThread; postMessage: typeof postMessage; checkIn: typeof checkIn; endPair: typeof endPair; reportPair: typeof reportPair }
const API: PairApi = { getThread, postMessage, checkIn, endPair, reportPair };

/** One pairing: the shared thread, the next check-in, and End or Report. Moderators can read and end it too. */
export default function PairScreen({ id: given, api = API }: { id?: string; api?: PairApi }) {
  const { t } = useT(moduleNamespace('mentorship'));
  const params = useParams();
  const id = given ?? params.id ?? '';
  const [data, setData] = useState<Thread | null | undefined>(undefined);
  const [body, setBody] = useState('');
  const [panel, setPanel] = useState<'end' | 'report' | null>(null);
  const [reason, setReason] = useState('');
  const [say, setSay] = useState<string | null>(null);
  const reload = useCallback(() => api.getThread(id).then((r) => setData(r.ok ? r.value : null), () => setData(null)), [api, id]);
  useEffect(() => { void reload(); }, [reload]);
  if (data === undefined) return <Skeleton className="h-80" />;
  if (data === null) return <EmptyState page title={t('pair.notFound')} />;
  const { pair } = data;
  const otherName = (data.you === 'mentor' ? pair.mentee : pair.mentor)?.name ?? t('me.away');
  const title = data.you === 'team'
    ? `${pair.mentor?.name ?? t('me.away')} · ${pair.mentee?.name ?? t('me.away')}`
    : data.you === 'mentor' ? t('me.mentoring', { name: otherName }) : t('me.mentoredBy', { name: otherName });

  const send = async () => {
    const r = await api.postMessage(id, body);
    if (r.ok) { setBody(''); await reload(); } else setSay(r.error.errors.join(' '));
  };
  const finish = async () => {
    const r = panel === 'end' ? await api.endPair(id, reason) : await api.reportPair(id, reason);
    setSay(r.ok ? t(panel === 'end' ? 'pair.endedNote' : 'pair.reported') : r.error.errors.join(' '));
    setPanel(null); setReason('');
    await reload();
  };

  return (
    <>
      <p className="mb-4 text-sm"><Link to={data.you === 'team' ? '/learn/mentors/manage' : '/learn/mentors/me'} className="underline">{t('pair.back')}</Link></p>
      <PageHeader title={title}>
        {pair.status === 'active'
          ? t('pair.next', { date: fmtDate(pair.nextCheckinAt ?? pair.startedAt) })
          : t('pair.endedOn', { date: fmtDate(pair.endedAt ?? pair.startedAt) })}
      </PageHeader>
      {say && <p role="status" className="mb-4 text-sm">{say}</p>}
      <ol className="mb-6 flex flex-col gap-2" aria-label={t('pair.thread')}>
        {data.messages.map((m) => (
          <li key={m.id} className={m.mine ? 'self-end' : 'self-start'}>
            <Card className="max-w-prose min-w-0 p-3">
              <p className="text-xs text-muted">{t(`pair.by.${m.mine ? 'you' : m.by}`)} · {fmtDateTime(m.at)}</p>
              <p className="whitespace-pre-line text-sm break-words [overflow-wrap:anywhere]">{m.body}</p>
            </Card>
          </li>
        ))}
      </ol>
      {data.canWrite && (
        <div className="mb-6 flex flex-col gap-2">
          <label className="text-sm">{t('pair.write')}<textarea className={field} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3} /></label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!body.trim()} onClick={send}>{t('pair.send')}</Button>
            <Button variant="secondary" onClick={async () => { const r = await api.checkIn(id); setSay(r.ok ? t('pair.checkedIn') : r.error.errors.join(' ')); await reload(); }}>{t('pair.checkIn')}</Button>
          </div>
        </div>
      )}
      {pair.status === 'active' && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          {panel ? (
            <>
              <label className="text-sm">{t(panel === 'end' ? 'pair.endWhy' : 'pair.reportWhy')}<textarea className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} rows={2} /></label>
              <div className="flex gap-2">
                <Button variant="danger" disabled={panel === 'report' && !reason.trim()} onClick={finish}>{t(panel === 'end' ? 'pair.end' : 'pair.report')}</Button>
                <Button variant="secondary" onClick={() => setPanel(null)}>{t('mentors.cancel')}</Button>
              </div>
            </>
          ) : (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setPanel('end')}>{t('pair.end')}</Button>
              {data.you !== 'team' && <Button variant="ghost" onClick={() => setPanel('report')}>{t('pair.report')}</Button>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
