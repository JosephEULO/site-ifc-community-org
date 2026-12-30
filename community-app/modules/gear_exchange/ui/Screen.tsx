/**
 * Gear exchange (gear_exchange): film gear members lend, give away or swap. No money changes hands through IFC.
 * Tabs: Available gear (search and filters), My gear, My requests; and List gear. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Card, EmptyState, Icon, PageHeader, Skeleton, isSignedIn, useT, useViewer } from '@/core/public';
import { CATEGORIES, OFFERS, gearApi, type Category, type GearApi, type ItemList, type Offer, type SentRequest } from '../client/api';
import { EMPTY_DRAFT, ItemCard, ItemForm, NS, NoMoney, SignInPrompt, day, field, tap } from './shared';

type Tab = 'all' | 'mine' | 'requests';
const TABS: Tab[] = ['all', 'mine', 'requests'];

export default function Screen({ api = gearApi }: { api?: GearApi }) {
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
      <NoMoney />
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
          <ItemForm initial={EMPTY_DRAFT} submitLabel={t('form.list')} onCancel={() => setAdding(false)}
            onSave={async (d) => { const r = await api.add(d); if (r.ok) navigate(`/gear/${r.value.id}`); return r; }} />
        </div>
      ) : (
        <div className="mb-4"><Button className={tap} onClick={() => setAdding(true)}><Icon name="plus" className="size-4" />{t('add')}</Button></div>
      )}
      {tab === 'requests' ? <SentRequests api={api} /> : <ItemsList key={tab} api={api} mine={tab === 'mine'} />}
    </>
  );
}

function ItemsList({ api, mine }: { api: GearApi; mine: boolean }) {
  const { t } = useT(NS);
  const id = useId();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [offer, setOffer] = useState<Offer | ''>('');
  const [search, setSearch] = useState({ q: '', category: '' as Category | '', offer: '' as Offer | '' });
  const [data, setData] = useState<ItemList | null | undefined>(undefined);
  const [more, setMore] = useState(false);
  const load = useCallback(async () => { setData(undefined); setData(await api.list({ ...search, mine })); }, [api, search, mine]);
  useEffect(() => { void load(); }, [load]);
  const loadMore = async () => {
    if (!data?.next) return;
    setMore(true);
    const next = await api.list({ ...search, mine, cursor: data.next });
    setMore(false);
    if (next) setData({ ...next, items: [...data.items, ...next.items] });
  };
  return (
    <>
      {!mine && (
        <form role="search" className="mb-6 grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); setSearch({ q, category, offer }); }}>
          <div><label htmlFor={`${id}-q`} className="sr-only">{t('search.label')}</label>
            <input id={`${id}-q`} type="search" value={q} maxLength={80} placeholder={t('search.placeholder')} onChange={(e) => setQ(e.target.value)} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-c`} className="sr-only">{t('search.category')}</label>
            <select id={`${id}-c`} value={category} onChange={(e) => setCategory(e.target.value as Category | '')} className={`${field} ${tap}`}>
              <option value="">{t('search.anyCategory')}</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{t(`category.${c}`)}</option>)}
            </select></div>
          <div><label htmlFor={`${id}-o`} className="sr-only">{t('search.offer')}</label>
            <select id={`${id}-o`} value={offer} onChange={(e) => setOffer(e.target.value as Offer | '')} className={`${field} ${tap}`}>
              <option value="">{t('search.anyOffer')}</option>
              {OFFERS.map((o) => <option key={o} value={o}>{t(`offer.${o}`)}</option>)}
            </select></div>
          <Button type="submit" variant="secondary" className={tap}><Icon name="search" className="size-4" />{t('search.go')}</Button>
        </form>
      )}
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState>}
      {data && data.items.length === 0 && <EmptyState title={t(mine ? 'empty.mine.title' : 'empty.all.title')}>{t(mine ? 'empty.mine.body' : 'empty.all.body')}</EmptyState>}
      {data && data.items.length > 0 && (
        <>
          <ul className="grid gap-4 md:grid-cols-2">{data.items.map((i) => <li key={i.id}><ItemCard item={i} /></li>)}</ul>
          {data.next && <div className="mt-6"><Button variant="secondary" className={tap} disabled={more} onClick={() => void loadMore()}>{t('more')}</Button></div>}
        </>
      )}
    </>
  );
}

function SentRequests({ api }: { api: GearApi }) {
  const { t } = useT(NS);
  const [list, setList] = useState<SentRequest[] | null | undefined>(undefined);
  const load = useCallback(async () => { setList(undefined); setList(await api.mine()); }, [api]);
  useEffect(() => { void load(); }, [load]);
  if (list === undefined) return <Skeleton className="h-40" />;
  if (list === null) return <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState>;
  if (list.length === 0) return <EmptyState title={t('empty.requests.title')}>{t('empty.requests.body')}</EmptyState>;
  return (
    <ul className="space-y-3">
      {list.map((r) => (
        <li key={r.id}>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <Link to={`/gear/${r.item.id}`} className="font-medium hover:underline">{r.item.title}</Link>
              <p className="text-sm text-muted">{t('request.withOwner', { name: r.owner.display_name })}{r.wanted_from && r.wanted_to ? ` · ${t('request.days', { from: day(r.wanted_from), to: day(r.wanted_to) })}` : ''}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="label-caps text-xs">{t(`requestStatus.${r.status}`)}</span>
              {r.status === 'pending' && <Button variant="ghost" size="sm" className={tap} onClick={async () => { if (await api.decide(r.id, 'cancel')) void load(); }}>{t('request.cancel')}</Button>}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
