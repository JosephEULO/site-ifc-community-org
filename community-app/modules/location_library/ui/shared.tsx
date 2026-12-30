/** Pieces both Location library pages use: the sign-in prompt, the add and edit form, and a place's card. */
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, moduleNamespace, useT } from '@/core/public';
import { FEATURES, KINDS, type Feature, type Place, type PlaceDraft, type Result } from '../client/api';

export const NS = moduleNamespace('location_library');
export const tap = 'min-h-11';
export const field = 'w-full border border-line bg-surface-2 p-2 text-sm';

export function SignInPrompt() {
  const { t } = useT(NS);
  return <EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState>;
}

export const EMPTY_DRAFT: PlaceDraft = { name: '', kind: '', area: '', description: '', features: [], access_notes: '', permit_notes: '' };
export const draftOf = (p: Place): PlaceDraft => ({
  name: p.name, kind: p.kind, area: p.area, description: p.description, features: p.features, access_notes: p.access_notes, permit_notes: p.permit_notes,
});

/** The form to share a place or change one. onSave answers with the place or the service's reason. */
export function PlaceForm({ initial, onSave, onCancel, submitLabel }: {
  initial: PlaceDraft; onSave: (d: PlaceDraft) => Promise<Result<Place>>; onCancel: () => void; submitLabel: string;
}) {
  const { t } = useT(NS);
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const toggle = (f: Feature) => setD({ ...d, features: d.features.includes(f) ? d.features.filter((x) => x !== f) : [...d.features, f] });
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
          <label htmlFor={`${id}-n`} className="block text-sm">{t('form.name')}</label>
          <input id={`${id}-n`} required minLength={3} maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={`${field} ${tap}`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-k`} className="block text-sm">{t('form.kind')}</label>
            <select id={`${id}-k`} required value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as PlaceDraft['kind'] })} className={`${field} ${tap}`}>
              <option value="">{t('form.pickKind')}</option>
              {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-a`} className="block text-sm">{t('form.area')}</label>
            <input id={`${id}-a`} required minLength={2} maxLength={80} value={d.area} aria-describedby={`${id}-ah`} onChange={(e) => setD({ ...d, area: e.target.value })} className={`${field} ${tap}`} />
            <p id={`${id}-ah`} className="mt-1 text-xs text-muted">{t('form.areaHint')}</p>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-d`} className="block text-sm">{t('form.description')}</label>
          <textarea id={`${id}-d`} maxLength={1500} rows={4} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} className={field} />
        </div>
        <fieldset>
          <legend className="text-sm">{t('form.features')}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <label key={f} className={`${tap} flex items-center gap-2 border border-line px-3 text-sm`}>
                <input type="checkbox" checked={d.features.includes(f)} onChange={() => toggle(f)} className="size-4" />{t(`feature.${f}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor={`${id}-x`} className="block text-sm">{t('form.access')}</label>
          <textarea id={`${id}-x`} maxLength={500} rows={2} value={d.access_notes} aria-describedby={`${id}-xh`} onChange={(e) => setD({ ...d, access_notes: e.target.value })} className={field} />
          <p id={`${id}-xh`} className="mt-1 text-xs text-muted">{t('form.accessHint')}</p>
        </div>
        <div>
          <label htmlFor={`${id}-p`} className="block text-sm">{t('form.permits')}</label>
          <textarea id={`${id}-p`} maxLength={500} rows={2} value={d.permit_notes} onChange={(e) => setD({ ...d, permit_notes: e.target.value })} className={field} />
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={tap} disabled={busy}>{submitLabel}</Button>
          <Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('form.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}

/** One place in the list. */
export function PlaceCard({ place, onSave }: { place: Place; onSave: (saved: boolean) => Promise<void> }) {
  const { t } = useT(NS);
  return (
    <Card as="article" className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl"><Link to={`/locations/${place.id}`} className="hover:underline">{place.name}</Link></h2>
          <p className="text-sm text-muted"><Icon name="pin" className="mr-1 inline size-4" />{t(`kind.${place.kind}`)} · {place.area}</p>
        </div>
        {place.status !== 'live' && <span className="label-caps text-xs text-muted">{t(`status.${place.status}`)}</span>}
      </div>
      {place.description && <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm">{place.description}</p>}
      {place.features.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={t('place.features')}>
          {place.features.map((f) => <li key={f} className="border border-line px-2 py-0.5 text-xs">{t(`feature.${f}`)}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">{t('place.by', { name: place.owner.display_name })}</span>
        {!place.mine && place.status === 'live' && (
          <Button variant="ghost" size="sm" className={tap} aria-pressed={place.saved} onClick={() => void onSave(!place.saved)}>
            <Icon name="saved" className="size-4" />{place.saved ? t('place.saved') : t('place.save')}
          </Button>
        )}
      </div>
    </Card>
  );
}
