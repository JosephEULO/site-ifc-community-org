import { useId, useState } from 'react';
import { Button, Card, canModerate, moduleNamespace, useT, useViewer } from '@/core/public';
import { KINDS, type Api, type Kind, type Listing, type ListingInput, type Reach, type Status } from '../client/api';

const input = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none';
/** What a new listing of each kind usually reaches. */
const USUAL: Partial<Record<Kind, Reach>> = { festival: 'everyone', film_office: 'state', grant: 'state' };

/** Add a listing, or change one. */
export function ListingForm({ listing, kind, api, onDone, onCancel }: { listing?: Listing; kind?: Kind; api: Api; onDone: (status: Status | undefined) => void; onCancel: () => void }) {
  const { t } = useT(moduleNamespace('film_resources'));
  const { viewer } = useViewer();
  const team = canModerate(viewer);
  const id = useId();
  const [x, setX] = useState<ListingInput>(() => listing
    ? { kind: listing.kind, title: listing.title, details: listing.details, price: listing.price, link: listing.link, reach: listing.reach, place: listing.place, deadline: listing.deadline }
    : { kind: kind ?? 'location', title: '', details: '', price: '', link: '', reach: USUAL[kind ?? 'location'] ?? 'city', place: viewer.member?.location ?? '', deadline: '' });
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ListingInput>(k: K, v: ListingInput[K]) => setX((was) => ({ ...was, [k]: v }));
  const field = (k: string) => `${id}-${k}`;
  const save = async () => {
    setSaving(true);
    const r = await api.save(x, listing?.id);
    setSaving(false);
    if (r.ok) onDone(r.status); else setErrors(r.errors);
  };
  return (
    <Card className="p-5">
      <form className="flex flex-col gap-4" aria-labelledby={field('h')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2 id={field('h')} className="font-display text-2xl leading-tight">{listing ? t('form.edit') : t('form.add')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('kind')}>{t('form.kind')}
            <select id={field('kind')} className={input} value={x.kind} onChange={(e) => { const k = e.target.value as Kind; setX((was) => ({ ...was, kind: k, ...(listing ? {} : { reach: USUAL[k] ?? 'city' }) })); }}>
              {KINDS.map((k) => <option key={k} value={k}>{t(`kinds.${k}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('title')}>{t('form.title')}
            <input id={field('title')} className={input} required maxLength={120} value={x.title} onChange={(e) => set('title', e.target.value)} placeholder={t(`examples.${x.kind}`)} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('details')}>{t('form.details')}
          <textarea id={field('details')} className={input} rows={4} maxLength={1500} value={x.details} onChange={(e) => set('details', e.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('reach')}>{t('form.reach')}
            <select id={field('reach')} className={input} value={x.reach} onChange={(e) => set('reach', e.target.value as Reach)}>
              {(['city', 'state', 'everyone'] as const).map((r) => <option key={r} value={r}>{t(`reach.${r}`)}</option>)}
            </select>
          </label>
          {x.reach !== 'everyone' && (
            <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('place')}>{x.reach === 'city' ? t('form.city') : t('form.state')}
              <input id={field('place')} className={input} maxLength={120} value={x.place} onChange={(e) => set('place', e.target.value)} aria-describedby={field('safe')} />
              <span id={field('safe')} className="text-xs font-normal text-text/75">{t('form.noAddress')}</span>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('price')}>{t('form.price')}
            <input id={field('price')} className={input} maxLength={80} value={x.price} onChange={(e) => set('price', e.target.value)} placeholder={t('form.priceExample')} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('deadline')}>{t('form.deadline')}
            <input id={field('deadline')} type="date" className={input} value={x.deadline} onChange={(e) => set('deadline', e.target.value)} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={field('link')}>{t('form.link')}
          <input id={field('link')} type="url" className={input} maxLength={500} value={x.link} onChange={(e) => set('link', e.target.value)} placeholder="https://" />
        </label>
        {team && !listing && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={x.fromTeam === true} onChange={(e) => set('fromTeam', e.target.checked)} />{t('form.fromTeam')}</label>
        )}
        {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {!team && <p className="text-sm text-text/80">{t('form.waits')}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving}>{t('form.save')}</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>{t('form.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}
