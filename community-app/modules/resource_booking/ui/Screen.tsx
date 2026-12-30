/**
 * Resource booking (resource_booking): spaces and kits members share for others to book. IFC takes no payments.
 * Tabs: Spaces (search and kind), My spaces, My bookings; and Share a space. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Card, EmptyState, Icon, PageHeader, Skeleton, isSignedIn, useT, useViewer } from '@/core/public';
import { KINDS, bookingApi, type BookingApi, type Kind, type MyBooking, type ResourceList } from '../client/api';
import { EMPTY_DRAFT, NS, NoPayments, ResourceCard, ResourceForm, SignInPrompt, When, field, tap } from './shared';

type Tab = 'all' | 'mine' | 'bookings';
const TABS: Tab[] = ['all', 'mine', 'bookings'];

export default function Screen({ api = bookingApi }: { api?: BookingApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('all');
  const [adding, setAdding] = useState(false);
  const header = <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>;
  if (!signedIn) return <>{header}<SignInPrompt /></>;
  return (
    <>
      {header}
      <NoPayments />
      <nav aria-label={t('tabs.label')} className="mb-4 flex flex-wrap gap-2 border-b border-line">
        {TABS.map((v) => (
          <button key={v} type="button" aria-current={v === tab ? 'page' : undefined} onClick={() => setTab(v)}
            className={`${tap} -mb-px border-b-2 px-4 text-sm ${v === tab ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text'}`}>
            {t(`tabs.${v}`)}
          </button>
        ))}
      </nav>
      {adding ? (
        <div className="mb-6">
          <h2 className="mb-3 font-display text-xl">{t('form.addTitle')}</h2>
          <ResourceForm initial={EMPTY_DRAFT} submitLabel={t('form.share')} onCancel={() => setAdding(false)}
            onSave={async (d) => { const r = await api.add(d); if (r.ok) navigate(`/bookings/${r.value.id}`); return r; }} />
        </div>
      ) : (
        <div className="mb-4"><Button className={tap} onClick={() => setAdding(true)}><Icon name="plus" className="size-4" />{t('add')}</Button></div>
      )}
      {tab === 'bookings' ? <MyBookings api={api} /> : <Resources key={tab} api={api} mine={tab === 'mine'} />}
    </>
  );
}

function Resources({ api, mine }: { api: BookingApi; mine: boolean }) {
  const { t } = useT(NS);
  const id = useId();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [search, setSearch] = useState({ q: '', kind: '' as Kind | '' });
  const [data, setData] = useState<ResourceList | null | undefined>(undefined);
  const [more, setMore] = useState(false);
  const load = useCallback(async () => { setData(undefined); setData(await api.list({ ...search, mine })); }, [api, search, mine]);
  useEffect(() => { void load(); }, [load]);
  const loadMore = async () => {
    if (!data?.next) return;
    setMore(true);
    const next = await api.list({ ...search, mine, cursor: data.next });
    setMore(false);
    if (next) setData({ ...next, resources: [...data.resources, ...next.resources] });
  };
  return (
    <>
      {!mine && (
        <form role="search" className="mb-6 grid gap-3 sm:grid-cols-[2fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); setSearch({ q, kind }); }}>
          <div><label htmlFor={`${id}-q`} className="sr-only">{t('search.label')}</label>
            <input id={`${id}-q`} type="search" value={q} maxLength={80} placeholder={t('search.placeholder')} onChange={(e) => setQ(e.target.value)} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-k`} className="sr-only">{t('search.kind')}</label>
            <select id={`${id}-k`} value={kind} onChange={(e) => setKind(e.target.value as Kind | '')} className={`${field} ${tap}`}>
              <option value="">{t('search.anyKind')}</option>
              {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
            </select></div>
          <Button type="submit" variant="secondary" className={tap}><Icon name="search" className="size-4" />{t('search.go')}</Button>
        </form>
      )}
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState>}
      {data && data.resources.length === 0 && <EmptyState title={t(mine ? 'empty.mine.title' : 'empty.all.title')}>{t(mine ? 'empty.mine.body' : 'empty.all.body')}</EmptyState>}
      {data && data.resources.length > 0 && (
        <>
          <ul className="grid gap-4 md:grid-cols-2">{data.resources.map((r) => <li key={r.id}><ResourceCard resource={r} /></li>)}</ul>
          {data.next && <div className="mt-6"><Button variant="secondary" className={tap} disabled={more} onClick={() => void loadMore()}>{t('more')}</Button></div>}
        </>
      )}
    </>
  );
}

function MyBookings({ api }: { api: BookingApi }) {
  const { t } = useT(NS);
  const [data, setData] = useState<{ upcoming: MyBooking[]; past: MyBooking[] } | null | undefined>(undefined);
  const load = useCallback(async () => { setData(undefined); setData(await api.mine()); }, [api]);
  useEffect(() => { void load(); }, [load]);
  if (data === undefined) return <Skeleton className="h-40" />;
  if (data === null) return <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState>;
  if (data.upcoming.length === 0 && data.past.length === 0) return <EmptyState title={t('empty.bookings.title')}>{t('empty.bookings.body')}</EmptyState>;
  const row = (b: MyBooking, open: boolean) => (
    <li key={b.id}>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <Link to={`/bookings/${b.resource.id}`} className="font-medium hover:underline">{b.resource.name}</Link>
          <p className="text-sm text-muted"><When slot={b} /> · {t('withOwner', { name: b.owner.display_name })}</p>
          {b.decided_note && <p className="text-sm">{t('note', { note: b.decided_note })}</p>}
        </div>
        <div className="flex items-center gap-2">
          <span className="label-caps text-xs">{t(`requestStatus.${b.status}`)}</span>
          {open && ['pending', 'accepted'].includes(b.status) && (
            <Button variant="ghost" size="sm" className={tap} onClick={async () => { if ((await api.decide(b.id, 'cancel')).ok) void load(); }}>{t('cancelBooking')}</Button>
          )}
        </div>
      </Card>
    </li>
  );
  return (
    <div className="space-y-6">
      {data.upcoming.length > 0 && <section><h2 className="mb-2 font-display text-lg">{t('upcoming')}</h2><ul className="space-y-3">{data.upcoming.map((b) => row(b, true))}</ul></section>}
      {data.past.length > 0 && <section><h2 className="mb-2 font-display text-lg">{t('past')}</h2><ul className="space-y-3">{data.past.map((b) => row(b, false))}</ul></section>}
    </div>
  );
}
