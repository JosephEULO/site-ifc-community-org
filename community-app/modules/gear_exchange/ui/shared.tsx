/** Pieces both Gear exchange pages use: the sign-in prompt, the no-money note, the add and edit form, and an item's card. */
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, fmtDate, moduleNamespace, useT } from '@/core/public';
import { CATEGORIES, CONDITIONS, OFFERS, type Item, type ItemDraft, type Result } from '../client/api';

export const NS = moduleNamespace('gear_exchange');
export const tap = 'min-h-11';
export const field = 'w-full border border-line bg-surface-2 p-2 text-sm';
/** A day (YYYY-MM-DD) in the member's language, without slipping a day in their time zone. */
export const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric', year: 'numeric' });

export function SignInPrompt() {
  const { t } = useT(NS);
  return <EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState>;
}

export function NoMoney() {
  const { t } = useT(NS);
  return <p className="mb-4 border-l-2 border-tungsten pl-3 text-sm">{t('noMoney')}</p>;
}

export const EMPTY_DRAFT: ItemDraft = { title: '', category: '', offer: '', condition: '', area: '', description: '', swap_wanted: '' };
export const draftOf = (i: Item): ItemDraft => ({
  title: i.title, category: i.category, offer: i.offer, condition: i.condition, area: i.area, description: i.description, swap_wanted: i.swap_wanted,
});

export function ItemForm({ initial, onSave, onCancel, submitLabel }: {
  initial: ItemDraft; onSave: (d: ItemDraft) => Promise<Result<Item>>; onCancel: () => void; submitLabel: string;
}) {
  const { t } = useT(NS);
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const select = (key: 'category' | 'offer' | 'condition', label: string, options: readonly string[]) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="block text-sm">{label}</label>
      <select id={`${id}-${key}`} required value={d[key]} onChange={(e) => setD({ ...d, [key]: e.target.value })} className={`${field} ${tap}`}>
        <option value="">{t('form.pick')}</option>
        {options.map((o) => <option key={o} value={o}>{t(`${key}.${o}`)}</option>)}
      </select>
    </div>
  );
  return (
    <Card className="p-4 sm:p-5">
      <form className="space-y-4" aria-label={submitLabel} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        const r = await onSave(d);
        setBusy(false);
        if (!r.ok) setError(r.message);
      }}>
        <div>
          <label htmlFor={`${id}-t`} className="block text-sm">{t('form.title')}</label>
          <input id={`${id}-t`} required minLength={3} maxLength={100} value={d.title} placeholder={t('form.titleHint')} onChange={(e) => setD({ ...d, title: e.target.value })} className={`${field} ${tap}`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {select('category', t('form.category'), CATEGORIES)}
          {select('offer', t('form.offer'), OFFERS)}
          {select('condition', t('form.condition'), CONDITIONS)}
        </div>
        <div>
          <label htmlFor={`${id}-a`} className="block text-sm">{t('form.area')}</label>
          <input id={`${id}-a`} required minLength={2} maxLength={80} value={d.area} aria-describedby={`${id}-ah`} onChange={(e) => setD({ ...d, area: e.target.value })} className={`${field} ${tap}`} />
          <p id={`${id}-ah`} className="mt-1 text-xs text-muted">{t('form.areaHint')}</p>
        </div>
        <div>
          <label htmlFor={`${id}-d`} className="block text-sm">{t('form.description')}</label>
          <textarea id={`${id}-d`} maxLength={1500} rows={4} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} className={field} />
        </div>
        {d.offer === 'swap' && (
          <div>
            <label htmlFor={`${id}-s`} className="block text-sm">{t('form.swapWanted')}</label>
            <input id={`${id}-s`} maxLength={300} value={d.swap_wanted} onChange={(e) => setD({ ...d, swap_wanted: e.target.value })} className={`${field} ${tap}`} />
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={tap} disabled={busy}>{submitLabel}</Button>
          <Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('form.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}

/** What an item's status means, in a few words. */
export function statusText(t: (k: string, o?: Record<string, unknown>) => string, item: Item) {
  if (item.status === 'lent') return item.lent_until ? t('status.lentUntil', { date: day(item.lent_until) }) : t('status.lent');
  return t(`status.${item.status}`);
}

export function ItemCard({ item }: { item: Item }) {
  const { t } = useT(NS);
  return (
    <Card as="article" className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl"><Link to={`/gear/${item.id}`} className="hover:underline">{item.title}</Link></h2>
          <p className="text-sm text-muted"><Icon name="camera" className="mr-1 inline size-4" />{t(`category.${item.category}`)} · {t(`condition.${item.condition}`)} · {item.area}</p>
        </div>
        <span className="label-caps border border-tungsten px-2 py-0.5 text-xs text-tungsten">{t(`offerBadge.${item.offer}`)}</span>
      </div>
      {item.description && <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm">{item.description}</p>}
      <p className="mt-3 flex flex-wrap gap-x-3 text-xs text-muted">
        <span>{t('item.by', { name: item.owner.display_name })}</span>
        {item.status !== 'available' && <span>{statusText(t, item)}</span>}
      </p>
    </Card>
  );
}
