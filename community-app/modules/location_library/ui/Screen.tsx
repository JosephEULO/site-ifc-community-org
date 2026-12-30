/**
 * Location library (location_library): places members could film at, with the area only (never a street address).
 * Search, filter by kind and by what is there, save places, and share your own. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, EmptyState, Icon, PageHeader, Skeleton, isSignedIn, useT, useViewer } from '@/core/public';
import { FEATURES, KINDS, locationsApi, type Feature, type Kind, type LocationsApi, type PlaceList, type View } from '../client/api';
import { EMPTY_DRAFT, NS, PlaceCard, PlaceForm, SignInPrompt, field, tap } from './shared';

const VIEWS: View[] = ['all', 'saved', 'mine'];

export default function Screen({ api = locationsApi }: { api?: LocationsApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const navigate = useNavigate();
  const [view, setView] = useState<View>('all');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [feature, setFeature] = useState<Feature | ''>('');
  const [search, setSearch] = useState({ q: '', kind: '' as Kind | '', feature: '' as Feature | '' });
  const [data, setData] = useState<PlaceList | null | undefined>(undefined);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const id = useId();

  const load = useCallback(async () => { setData(undefined); setData(await api.list({ ...search, view })); }, [api, search, view]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>;
  if (!signedIn) return <>{header}<SignInPrompt /></>;

  const loadMore = async () => {
    if (!data?.next) return;
    setMore(true);
    const next = await api.list({ ...search, view, cursor: data.next });
    setMore(false);
    if (next) setData({ ...next, places: [...data.places, ...next.places] });
  };
  const toggleSave = async (placeId: string, saved: boolean) => {
    if (!(await api.save(placeId, saved)) || !data) return;
    setData({ ...data, places: data.places.map((p) => (p.id === placeId ? { ...p, saved, saves: p.saves + (saved ? 1 : -1) } : p)).filter((p) => view !== 'saved' || p.saved) });
  };

  return (
    <>
      {header}
      <nav aria-label={t('views.label')} className="mb-4 flex flex-wrap gap-2 border-b border-line">
        {VIEWS.map((v) => (
          <button key={v} type="button" aria-current={v === view ? 'page' : undefined} onClick={() => setView(v)}
            className={`${tap} -mb-px border-b-2 px-4 text-sm ${v === view ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text'}`}>
            {t(`views.${v}`)}
          </button>
        ))}
      </nav>

      {adding ? (
        <div className="mb-6">
          <h2 className="mb-2 font-display text-xl">{t('form.addTitle')}</h2>
          <p className="mb-3 text-sm text-muted">{t('form.addIntro')}</p>
          <PlaceForm initial={EMPTY_DRAFT} submitLabel={t('form.share')} onCancel={() => setAdding(false)}
            onSave={async (d) => { const r = await api.add(d); if (r.ok) navigate(`/locations/${r.value.id}`); return r; }} />
        </div>
      ) : (
        <div className="mb-4"><Button className={tap} onClick={() => setAdding(true)}><Icon name="plus" className="size-4" />{t('add')}</Button></div>
      )}

      <form role="search" className="mb-6 grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); setSearch({ q, kind, feature }); }}>
        <div>
          <label htmlFor={`${id}-q`} className="sr-only">{t('search.label')}</label>
          <input id={`${id}-q`} type="search" value={q} maxLength={80} placeholder={t('search.placeholder')} onChange={(e) => setQ(e.target.value)} className={`${field} ${tap}`} />
        </div>
        <div>
          <label htmlFor={`${id}-k`} className="sr-only">{t('search.kind')}</label>
          <select id={`${id}-k`} value={kind} onChange={(e) => setKind(e.target.value as Kind | '')} className={`${field} ${tap}`}>
            <option value="">{t('search.anyKind')}</option>
            {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-f`} className="sr-only">{t('search.feature')}</label>
          <select id={`${id}-f`} value={feature} onChange={(e) => setFeature(e.target.value as Feature | '')} className={`${field} ${tap}`}>
            <option value="">{t('search.anyFeature')}</option>
            {FEATURES.map((f) => <option key={f} value={f}>{t(`feature.${f}`)}</option>)}
          </select>
        </div>
        <Button type="submit" variant="secondary" className={tap}><Icon name="search" className="size-4" />{t('search.go')}</Button>
      </form>

      {data === undefined && <Skeleton className="h-64" />}
      {data === null && (
        <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState>
      )}
      {data && data.places.length === 0 && <EmptyState title={t(`empty.${view}.title`)}>{t(`empty.${view}.body`)}</EmptyState>}
      {data && data.places.length > 0 && (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {data.places.map((p) => <li key={p.id}><PlaceCard place={p} onSave={(s) => toggleSave(p.id, s)} /></li>)}
          </ul>
          {data.next && <div className="mt-6"><Button variant="secondary" className={tap} disabled={more} onClick={() => void loadMore()}>{t('more')}</Button></div>}
        </>
      )}
    </>
  );
}
