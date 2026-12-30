/**
 * One place in the Location library: what it is, what is there, access and permits, who shared it (their profile is where
 * to send a message), Save, and for its owner Change and Archive; a moderator or the Super Admin can hide it with a reason.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, isSignedIn, useT, useViewer } from '@/core/public';
import { locationsApi, type LocationsApi, type Place } from '../client/api';
import { NS, PlaceForm, SignInPrompt, draftOf, field, tap } from './shared';

export default function PlaceScreen({ api = locationsApi, placeId }: { api?: LocationsApi; placeId?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const id = placeId ?? params.id ?? '';
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<{ place: Place; can_hide: boolean } | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => setData(await api.one(id)), [api, id]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const back = <Link to="/locations" className={`${tap} mb-2 inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('back')}</Link>;
  if (!signedIn) return <><PageHeader title={t('title')}>{t('intro')}</PageHeader><SignInPrompt /></>;
  if (data === undefined) return <>{back}<Skeleton className="h-64" /></>;
  if (data === null) return <>{back}<EmptyState title={t('notFound.title')}>{t('notFound.body')}</EmptyState></>;

  const { place } = data;
  const act = async (ok: Promise<boolean>) => { setFailed(false); if (await ok) await load(); else setFailed(true); };
  if (editing) {
    return (
      <>
        {back}
        <h1 className="mb-3 font-display text-2xl">{t('form.editTitle')}</h1>
        <PlaceForm initial={draftOf(place)} submitLabel={t('form.saveChanges')} onCancel={() => setEditing(false)}
          onSave={async (d) => { const r = await api.edit(place.id, d); if (r.ok) { setEditing(false); setData({ ...data, place: r.value }); } return r; }} />
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader eyebrow={`${t(`kind.${place.kind}`)} · ${place.area}`} title={place.name}>{null}</PageHeader>
      {place.status !== 'live' && (
        <p role="status" className="mb-4 border border-line p-3 text-sm">
          {t(`status.${place.status}Long`)}{place.hidden_reason ? ` ${t('status.reason', { reason: place.hidden_reason })}` : ''}
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          {place.description && <p className="whitespace-pre-line">{place.description}</p>}
          {place.features.length > 0 && (
            <section>
              <h2 className="label-caps text-xs text-muted">{t('place.features')}</h2>
              <ul className="mt-2 flex flex-wrap gap-2">{place.features.map((f) => <li key={f} className="border border-line px-2 py-1 text-sm">{t(`feature.${f}`)}</li>)}</ul>
            </section>
          )}
          {place.access_notes && <section><h2 className="label-caps text-xs text-muted">{t('form.access')}</h2><p className="mt-1 whitespace-pre-line text-sm">{place.access_notes}</p></section>}
          {place.permit_notes && <section><h2 className="label-caps text-xs text-muted">{t('form.permits')}</h2><p className="mt-1 whitespace-pre-line text-sm">{place.permit_notes}</p></section>}
        </div>
        <Card className="h-fit space-y-3 p-4">
          <p className="text-sm">{t('place.sharedBy', { name: place.owner.display_name, date: fmtDate(place.created_at, { month: 'short', day: 'numeric', year: 'numeric' }) })}</p>
          {!place.mine && place.owner.handle && (
            <ButtonLink to={`/members/${place.owner.handle}`} variant="secondary" className={tap}><Icon name="messages" className="size-4" />{t('place.contact', { name: place.owner.display_name })}</ButtonLink>
          )}
          <p className="text-xs text-muted">{t('place.safety')}</p>
          {!place.mine && place.status === 'live' && (
            <Button variant="ghost" className={tap} aria-pressed={place.saved} onClick={() => void act(api.save(place.id, !place.saved))}>
              <Icon name="saved" className="size-4" />{place.saved ? t('place.saved') : t('place.save')}
            </Button>
          )}
          {place.mine && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              {place.status !== 'hidden' && <Button variant="secondary" className={tap} onClick={() => setEditing(true)}>{t('owner.edit')}</Button>}
              {place.status === 'live' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(place.id, true))}><Icon name="archive" className="size-4" />{t('owner.archive')}</Button>}
              {place.status === 'archived' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(place.id, false))}>{t('owner.restore')}</Button>}
            </div>
          )}
          {data.can_hide && !place.mine && <HideControl place={place} api={api} onDone={(ok) => void act(ok)} />}
          {failed && <p role="alert" className="text-sm text-danger">{t('failed')}</p>}
        </Card>
      </div>
    </>
  );
}

function HideControl({ place, api, onDone }: { place: Place; api: LocationsApi; onDone: (p: Promise<boolean>) => void }) {
  const { t } = useT(NS);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const id = useId();
  if (place.status === 'hidden') return <Button variant="ghost" className={tap} onClick={() => onDone(api.hide(place.id, false))}>{t('team.show')}</Button>;
  if (!open) return <Button variant="ghost" className={tap} onClick={() => setOpen(true)}><Icon name="moderation" className="size-4" />{t('team.hide')}</Button>;
  return (
    <form className="space-y-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); onDone(api.hide(place.id, true, reason)); }}>
      <label htmlFor={id} className="block text-sm">{t('team.reason')}</label>
      <textarea id={id} required minLength={3} maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={tap}>{t('team.confirm')}</Button>
        <Button type="button" variant="secondary" className={tap} onClick={() => setOpen(false)}>{t('form.cancel')}</Button>
      </div>
    </form>
  );
}
