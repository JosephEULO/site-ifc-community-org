import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, Card, EmptyState, PageHeader, Skeleton, canModerate, fmtDate, moduleNamespace, useT, useViewer } from '@/core/public';
import { closeReport, endPair, getManaged, setMentorStatus, type Managed } from '../client/api';

export interface ManageApi { getManaged: typeof getManaged; setMentorStatus: typeof setMentorStatus; closeReport: typeof closeReport; endPair: typeof endPair }
// One object for every render: an inline default would be new each time and reload in a loop.
const API: ManageApi = { getManaged, setMentorStatus, closeReport, endPair };

/** Mentorship › Manage (moderators and the Super Admin): approve mentors, see and end pairings, handle reports. */
export default function ManageScreen({ api = API }: { api?: ManageApi }) {
  const { t } = useT(moduleNamespace('mentorship'));
  const { viewer } = useViewer();
  const team = canModerate(viewer);
  const [data, setData] = useState<Managed | null | undefined>(undefined);
  const reload = useCallback(() => api.getManaged().then((r) => setData(r.ok ? r.value : null), () => setData(null)), [api]);
  useEffect(() => { if (team) void reload(); }, [reload, team]);
  if (!team) return <EmptyState page title={t('manage.title')}>{t('manage.teamOnly')}</EmptyState>;
  if (data === undefined) return <Skeleton className="h-80" />;
  if (data === null) return <p role="alert">{t('mentors.failed')}</p>;
  const act = async (fn: () => Promise<unknown>) => { await fn(); await reload(); };

  return (
    <>
      <PageHeader title={t('manage.title')}>{t('manage.intro')}</PageHeader>
      <p className="mb-6 text-sm text-muted">{t('manage.privacy')}</p>
      <section aria-labelledby="reports" className="mb-10">
        <h2 id="reports" className="mb-3 font-display text-3xl">{t('manage.reports')}</h2>
        {data.reports.length === 0 ? <p className="text-sm text-muted">{t('manage.noReports')}</p> : (
          <ul className="flex flex-col gap-2">
            {data.reports.map((r) => (
              <Card as="li" key={r.id} className="flex flex-col gap-2 p-4">
                <p className="text-xs text-muted">{r.reporter ?? t('me.away')} · {fmtDate(r.at)}</p>
                <p className="whitespace-pre-line text-sm">{r.reason}</p>
                <div className="flex gap-2">
                  <Link to={`/learn/mentors/pairs/${r.pairId}`} className="inline-flex min-h-11 items-center text-sm underline">{t('manage.openPair')}</Link>
                  <Button variant="secondary" onClick={() => act(() => api.closeReport(r.id))}>{t('manage.closeReport')}</Button>
                </div>
              </Card>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="mentors" className="mb-10">
        <h2 id="mentors" className="mb-3 font-display text-3xl">{t('manage.mentors')}</h2>
        {data.mentors.length === 0 ? <p className="text-sm text-muted">{t('manage.noMentors')}</p> : (
          <ul className="flex flex-col gap-2">
            {data.mentors.map((m) => (
              <Card as="li" key={m.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">{m.name} <span className="label-caps text-xs text-tungsten">{t(`me.mentorStatus.${m.status ?? 'pending'}`)}</span></p>
                  <p className="text-xs text-muted">{m.topics.join(', ')} · {t('manage.capacity', { count: m.capacity })}</p>
                </div>
                <div className="flex gap-2">
                  {m.status !== 'approved' && <Button onClick={() => act(() => api.setMentorStatus(m.id, 'approved'))}>{t('manage.approve')}</Button>}
                  {m.status === 'approved' && <Button variant="secondary" onClick={() => act(() => api.setMentorStatus(m.id, 'paused'))}>{t('manage.pause')}</Button>}
                  <Button variant="danger" onClick={() => act(() => api.setMentorStatus(m.id, 'removed'))}>{t('manage.remove')}</Button>
                </div>
              </Card>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="pairs">
        <h2 id="pairs" className="mb-3 font-display text-3xl">{t('manage.pairs')}</h2>
        {data.pairs.length === 0 ? <p className="text-sm text-muted">{t('me.noPairs')}</p> : (
          <ul className="flex flex-col gap-2">
            {data.pairs.map((p) => (
              <Card as="li" key={p.id} className="flex items-center justify-between gap-2 p-4">
                <p className="text-sm">{p.mentor?.name ?? t('me.away')} → {p.mentee?.name ?? t('me.away')} · {p.status === 'active' ? t('me.since', { date: fmtDate(p.startedAt) }) : t('me.ended')}</p>
                {p.status === 'active' && <Button variant="ghost" onClick={() => act(() => api.endPair(p.id, ''))}>{t('pair.end')}</Button>}
              </Card>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
