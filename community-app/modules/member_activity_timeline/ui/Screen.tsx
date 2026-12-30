/**
 * Member activity timeline (member_activity_timeline): /timeline is my own, with who I show it to; /timeline/:handle is
 * another member's, if they show it to members. Only what is already out in the open on the site is listed, newest first,
 * with More for older items. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { SHOWN, timelineApi, type Item, type Person, type Shown, type TimelineApi } from '../client/api';

const NS = moduleNamespace('member_activity_timeline');
const tap = 'min-h-11';

/** Where an item opens, or null for the joined line. */
export function linkOf(item: Item): string | null {
  if (!item.id) return null;
  if (item.kind === 'post') return `/posts/${item.id}`;
  if (item.kind === 'event') return `/events/${item.id}`;
  if (item.kind === 'challenge' || item.kind === 'challenge_joined') return `/challenges/${item.id}`;
  return `/projects/${item.id}`;
}

interface Loaded { person: Person; items: Item[]; next: string | null; shown?: Shown; own: boolean }

export default function Screen({ api = timelineApi, handle: given }: { api?: TimelineApi; handle?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const handle = given ?? params.handle ?? '';
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<Loaded | 'hidden' | null | undefined>(undefined);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const fetchPage = useCallback(async (before?: string | null): Promise<Loaded | 'hidden' | null> => {
    if (!handle) {
      const r = await api.mine(before);
      return r ? { person: r.person, items: r.items, next: r.next, shown: r.shown, own: true } : null;
    }
    const r = await api.theirs(handle, before);
    return r === 'hidden' || r === null ? r : { person: r.person, items: r.items, next: r.next, own: r.own };
  }, [api, handle]);
  const load = useCallback(async () => { setData(undefined); setData(await fetchPage()); }, [fetchPage]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = (title: string) => <PageHeader eyebrow={t('eyebrow')} title={title}>{t('intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header(t('title'))}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  if (data === undefined) return <>{header(t('title'))}<Skeleton className="h-64" /></>;
  if (data === 'hidden') return <>{header(t('title'))}<EmptyState title={t('hidden.title')}>{t('hidden.body')}</EmptyState></>;
  if (data === null) return <>{header(t('title'))}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState></>;

  const loadMore = async () => {
    setMore(true); setFailed(false);
    const r = await fetchPage(data.next);
    setMore(false);
    if (r && r !== 'hidden') setData({ ...data, items: [...data.items, ...r.items], next: r.next });
    else setFailed(true);
  };
  const choose = async (shown: Shown) => {
    setFailed(false);
    if (await api.choose(shown)) setData({ ...data, shown });
    else setFailed(true);
  };
  const title = data.own ? t('mine') : t('theirs', { name: data.person.display_name });

  return (
    <>
      {header(title)}
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <section aria-label={t('listLabel')}>
          {data.items.length === 0
            ? <p className="text-sm">{t('empty')}</p>
            : <ol className="space-y-3">{data.items.map((item) => <Row key={`${item.kind}:${item.id ?? ''}`} item={item} name={data.person.display_name} />)}</ol>}
          {data.next && (
            <Button variant="secondary" className={`${tap} mt-4`} disabled={more} onClick={() => void loadMore()}>{more ? t('loading') : t('more')}</Button>
          )}
          {failed && <p role="alert" className="mt-3 text-sm text-danger">{t('failed')}</p>}
        </section>
        <aside className="space-y-4">
          {data.own && data.shown && <WhoSees shown={data.shown} onChoose={(s) => void choose(s)} />}
          {data.person.handle && <Link to={`/members/${data.person.handle}`} className={`${tap} inline-flex items-center text-sm text-tungsten hover:underline`}>{t('profile')}</Link>}
        </aside>
      </div>
    </>
  );
}

function Row({ item, name }: { item: Item; name: string }) {
  const { t } = useT(NS);
  const to = linkOf(item);
  const what = t(`kind.${item.kind}`, { name });
  return (
    <li>
      <Card className="p-3">
        <p className="text-xs text-muted"><time dateTime={item.at}>{fmtDate(item.at, { month: 'short', day: 'numeric', year: 'numeric' })}</time> · {what}</p>
        {to && (
          <Link to={to} className={`${tap} flex items-center font-medium hover:underline`}>{item.title || t('untitled')}</Link>
        )}
      </Card>
    </li>
  );
}

function WhoSees({ shown, onChoose }: { shown: Shown; onChoose: (s: Shown) => void }) {
  const { t } = useT(NS);
  const id = useId();
  return (
    <Card as="section" aria-labelledby={id} className="p-4">
      <h2 id={id} className="mb-1 font-display text-lg">{t('who.title')}</h2>
      <p className="mb-3 text-sm">{t('who.body')}</p>
      <div role="radiogroup" aria-labelledby={id} className="space-y-1">
        {SHOWN.map((s) => (
          <label key={s} className={`${tap} flex items-center gap-2 text-sm`}>
            <input type="radio" name={`${id}-shown`} checked={shown === s} onChange={() => onChoose(s)} />
            {t(`who.${s}`)}
          </label>
        ))}
      </div>
    </Card>
  );
}
