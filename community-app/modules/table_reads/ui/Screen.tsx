/**
 * Events › Table reads (table_reads): upcoming table reads, with how many readers each still needs, and the member's own
 * upcoming events they can turn into one. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDateTime, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { tableReadsApi, type ListItem, type MyEvent, type TableReadsApi } from '../client/api';

const NS = moduleNamespace('table_reads');
const tap = 'min-h-11';

export default function Screen({ api = tableReadsApi }: { api?: TableReadsApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<{ reads: ListItem[]; my_events: MyEvent[] } | null | undefined>(undefined);
  const load = useCallback(async () => setData(await api.list()), [api]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);
  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  return (
    <>
      {header}
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && (
        <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setData(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>
      )}
      {data && (
        <div className="space-y-8">
          {data.reads.length === 0 ? <EmptyState title={t('list.emptyTitle')}>{t('list.empty')}</EmptyState> : (
            <ul className="grid gap-3 md:grid-cols-2" aria-label={t('list.label')}>
              {data.reads.map((r) => (
                <li key={r.id}>
                  <Card className="h-full p-4">
                    <p className="label-caps text-xs text-muted">{fmtDateTime(r.starts_at)} · {r.online ? t('list.online') : r.location}</p>
                    <h2 className="mt-1 break-words font-display text-lg">
                      <Link to={`/table-reads/${r.id}`} className={`${tap} inline-flex items-center hover:text-tungsten`}>{r.script_title}</Link>
                    </h2>
                    <p className="break-words text-sm text-muted">{t('list.event', { title: r.title, host: r.host_name })}</p>
                    <p className="mt-2 text-sm">{r.open > 0 ? t('list.open', { count: r.open }) : t('list.full')}</p>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          {data.my_events.length > 0 && (
            <section aria-labelledby="tr-host">
              <h2 id="tr-host" className="mb-1 font-display text-xl">{t('host.title')}</h2>
              <p className="mb-3 text-sm text-muted">{t('host.intro')}</p>
              <ul className="space-y-2">
                {data.my_events.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 border border-line px-4 py-2">
                    <span className="min-w-0 break-words text-sm">{e.title} <span className="text-muted">· {fmtDateTime(e.starts_at)}</span></span>
                    <ButtonLink to={`/table-reads/${e.id}`} variant="secondary" className={tap}>{t('host.make')}</ButtonLink>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
