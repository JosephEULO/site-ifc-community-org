/**
 * One space or kit: what it is, house rules, the times already taken, a booking form for other members (day, start and end
 * in their own time zone), and for its owner the requests to accept or decline, Open or Pause booking, Change and Archive.
 * A moderator or the Super Admin can hide it with a reason. IFC takes no payments.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, isSignedIn, useT, useViewer } from '@/core/public';
import { bookingApi, localToUtc, type Booking, type BookingApi, type Resource, type ResourcePage } from '../client/api';
import { NS, NoPayments, ResourceForm, SignInPrompt, When, draftOf, field, tap } from './shared';

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };

export default function ResourceScreen({ api = bookingApi, resourceId }: { api?: BookingApi; resourceId?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const id = resourceId ?? params.id ?? '';
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<ResourcePage | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => setData(await api.one(id)), [api, id]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const back = <Link to="/bookings" className={`${tap} mb-2 inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('back')}</Link>;
  if (!signedIn) return <><PageHeader title={t('title')}>{t('intro')}</PageHeader><SignInPrompt /></>;
  if (data === undefined) return <>{back}<Skeleton className="h-64" /></>;
  if (data === null) return <>{back}<EmptyState title={t('notFound.title')}>{t('notFound.body')}</EmptyState></>;
  const { resource } = data;
  const act = async (p: Promise<boolean | { ok: boolean; message?: string }>) => {
    setFailed(null);
    const r = await p;
    const ok = typeof r === 'boolean' ? r : r.ok;
    if (ok) await load(); else setFailed((typeof r === 'object' && r.message) || t('failed'));
  };

  if (editing) {
    return (
      <>
        {back}
        <h1 className="mb-3 font-display text-2xl">{t('form.editTitle')}</h1>
        <ResourceForm initial={draftOf(resource)} submitLabel={t('form.saveChanges')} onCancel={() => setEditing(false)}
          onSave={async (d) => { const r = await api.edit(resource.id, d); if (r.ok) { setEditing(false); await load(); } return r; }} />
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader eyebrow={`${t(`kind.${resource.kind}`)} · ${resource.area}`} title={resource.name}>{null}</PageHeader>
      <NoPayments />
      {resource.status !== 'active' && (
        <p role="status" className="mb-4 border border-line p-3 text-sm">
          {t(`status.${resource.status}Long`)}{resource.hidden_reason ? ` ${t('status.reason', { reason: resource.hidden_reason })}` : ''}
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {resource.capacity && <li>{t('fits', { count: resource.capacity })}</li>}
            <li>{t('noticeShort', { count: resource.min_notice_hours })}</li>
            <li>{t('maxShort', { count: resource.max_hours })}</li>
          </ul>
          {resource.description && <p className="whitespace-pre-line">{resource.description}</p>}
          {resource.usually_available && <p className="text-sm">{t('usually', { when: resource.usually_available })}</p>}
          {resource.house_rules && <section><h2 className="label-caps text-xs text-muted">{t('form.houseRules')}</h2><p className="mt-1 whitespace-pre-line text-sm">{resource.house_rules}</p></section>}
          <section>
            <h2 className="mb-2 font-display text-lg">{t('taken.title')}</h2>
            {data.taken.length === 0 ? <p className="text-sm text-muted">{t('taken.none')}</p> : (
              <ul className="space-y-1 text-sm">{data.taken.map((s) => <li key={s.starts_at}><When slot={s} /></li>)}</ul>
            )}
          </section>
          {!resource.mine && resource.status === 'active' && <BookForm resource={resource} api={api} onSent={load} />}
          {!resource.mine && data.requests.length > 0 && (
            <section>
              <h2 className="mb-2 font-display text-lg">{t('yourRequests')}</h2>
              <Requests list={data.requests} owner={false} onAct={(r, a, note) => void act(api.decide(r.id, a, note))} />
            </section>
          )}
          {resource.mine && (
            <section>
              <h2 className="mb-2 font-display text-lg">{t('inbox')}</h2>
              {data.requests.length === 0 ? <p className="text-sm text-muted">{t('noRequests')}</p>
                : <Requests list={data.requests} owner onAct={(r, a, note) => void act(api.decide(r.id, a, note))} />}
            </section>
          )}
        </div>
        <Card className="h-fit space-y-3 p-4">
          <p className="text-sm">{t('sharedBy', { name: resource.owner.display_name })}</p>
          {!resource.mine && resource.owner.handle && (
            <ButtonLink to={`/members/${resource.owner.handle}`} variant="secondary" className={tap}><Icon name="messages" className="size-4" />{t('contact', { name: resource.owner.display_name })}</ButtonLink>
          )}
          {resource.mine && resource.status !== 'hidden' && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Button variant="secondary" className={tap} onClick={() => setEditing(true)}>{t('owner.edit')}</Button>
              {resource.status === 'active' && <Button variant="ghost" className={tap} onClick={() => void act(api.edit(resource.id, { status: 'paused' }))}>{t('owner.pause')}</Button>}
              {resource.status === 'paused' && <Button variant="ghost" className={tap} onClick={() => void act(api.edit(resource.id, { status: 'active' }))}>{t('owner.open')}</Button>}
              {resource.status !== 'archived' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(resource.id, true))}><Icon name="archive" className="size-4" />{t('owner.archive')}</Button>}
              {resource.status === 'archived' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(resource.id, false))}>{t('owner.restore')}</Button>}
            </div>
          )}
          {data.can_hide && !resource.mine && <HideControl resource={resource} api={api} onDone={(p) => void act(p)} />}
          {failed && <p role="alert" className="text-sm text-danger">{failed}</p>}
        </Card>
      </div>
    </>
  );
}

function BookForm({ resource, api, onSent }: { resource: Resource; api: BookingApi; onSent: () => Promise<void> }) {
  const { t } = useT(NS);
  const id = useId();
  const [day, setDay] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="p-4">
      <form className="space-y-3" aria-label={t('book.title')} onSubmit={async (e) => {
        e.preventDefault();
        const starts = localToUtc(day, from);
        const ends = localToUtc(day, to);
        if (!starts || !ends) { setError(t('book.pickTimes')); return; }
        setBusy(true); setError(null);
        const r = await api.book(resource.id, starts, ends, purpose);
        setBusy(false);
        if (r.ok) await onSent(); else setError(r.message);
      }}>
        <h2 className="font-display text-lg">{t('book.title')}</h2>
        <p className="text-xs text-muted">{t('book.zone', { zone: zone() })}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor={`${id}-d`} className="block text-sm">{t('book.day')}</label>
            <input id={`${id}-d`} type="date" required value={day} onChange={(e) => setDay(e.target.value)} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-f`} className="block text-sm">{t('book.from')}</label>
            <input id={`${id}-f`} type="time" required value={from} onChange={(e) => setFrom(e.target.value)} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-t`} className="block text-sm">{t('book.to')}</label>
            <input id={`${id}-t`} type="time" required value={to} onChange={(e) => setTo(e.target.value)} className={`${field} ${tap}`} /></div>
        </div>
        <div><label htmlFor={`${id}-p`} className="block text-sm">{t('book.purpose')}</label>
          <textarea id={`${id}-p`} required maxLength={500} rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} className={field} /></div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" className={tap} disabled={busy}>{t('book.send')}</Button>
      </form>
    </Card>
  );
}

type Act = (r: Booking, a: 'accept' | 'decline' | 'cancel', note?: string) => void;

function Requests({ list, owner, onAct }: { list: Booking[]; owner: boolean; onAct: Act }) {
  return <ul className="space-y-3">{list.map((r) => <li key={r.id}><RequestRow r={r} owner={owner} onAct={onAct} /></li>)}</ul>;
}

function RequestRow({ r, owner, onAct }: { r: Booking; owner: boolean; onAct: Act }) {
  const { t } = useT(NS);
  const [cancelling, setCancelling] = useState(false);
  const [note, setNote] = useState('');
  const noteId = useId();
  return (
    <Card className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{owner ? r.requester.display_name : t('you')}</span>
        <span className="label-caps text-xs">{t(`requestStatus.${r.status}`)}</span>
      </div>
      <p className="text-sm text-muted"><When slot={r} /></p>
      <p className="whitespace-pre-line text-sm">{r.purpose}</p>
      {r.decided_note && <p className="text-sm">{t('note', { note: r.decided_note })}</p>}
      {cancelling ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); onAct(r, 'cancel', note); }}>
          <label htmlFor={noteId} className="block text-sm">{t('cancelWhy')}</label>
          <input id={noteId} required minLength={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} ${tap}`} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" className={tap}>{t('cancelBooking')}</Button>
            <Button type="button" size="sm" variant="secondary" className={tap} onClick={() => setCancelling(false)}>{t('form.cancel')}</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {owner && r.status === 'pending' && <Button size="sm" className={tap} onClick={() => onAct(r, 'accept')}>{t('accept')}</Button>}
          {owner && r.status === 'pending' && <Button size="sm" variant="secondary" className={tap} onClick={() => onAct(r, 'decline')}>{t('decline')}</Button>}
          {owner && r.status === 'accepted' && <Button size="sm" variant="ghost" className={tap} onClick={() => setCancelling(true)}>{t('cancelBooking')}</Button>}
          {owner && r.requester.handle && <ButtonLink to={`/members/${r.requester.handle}`} variant="ghost" size="sm" className={tap}>{t('profile')}</ButtonLink>}
          {!owner && ['pending', 'accepted'].includes(r.status) && <Button size="sm" variant="ghost" className={tap} onClick={() => onAct(r, 'cancel')}>{t('cancelBooking')}</Button>}
        </div>
      )}
    </Card>
  );
}

function HideControl({ resource, api, onDone }: { resource: Resource; api: BookingApi; onDone: (p: Promise<boolean>) => void }) {
  const { t } = useT(NS);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const id = useId();
  if (resource.status === 'hidden') return <Button variant="ghost" className={tap} onClick={() => onDone(api.hide(resource.id, false))}>{t('team.show')}</Button>;
  if (!open) return <Button variant="ghost" className={tap} onClick={() => setOpen(true)}><Icon name="moderation" className="size-4" />{t('team.hide')}</Button>;
  return (
    <form className="space-y-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); onDone(api.hide(resource.id, true, reason)); }}>
      <label htmlFor={id} className="block text-sm">{t('team.reason')}</label>
      <textarea id={id} required minLength={3} maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={tap}>{t('team.confirm')}</Button>
        <Button type="button" variant="secondary" className={tap} onClick={() => setOpen(false)}>{t('form.cancel')}</Button>
      </div>
    </form>
  );
}
