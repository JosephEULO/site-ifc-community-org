/**
 * One piece of gear: what it is and who has it (their profile is where to send a message), a request form for other members
 * (with the days needed, for a loan), the owner's requests to accept or decline, Mark returned, Change and Archive; a
 * moderator or the Super Admin can hide it with a reason.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, isSignedIn, useT, useViewer } from '@/core/public';
import { gearApi, type Action, type GearApi, type GearRequest, type Item, type ItemPage } from '../client/api';
import { ItemForm, NS, NoMoney, SignInPrompt, day, draftOf, field, statusText, tap } from './shared';

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function ItemScreen({ api = gearApi, itemId }: { api?: GearApi; itemId?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const id = itemId ?? params.id ?? '';
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<ItemPage | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => setData(await api.one(id)), [api, id]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const back = <Link to="/gear" className={`${tap} mb-2 inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('back')}</Link>;
  if (!signedIn) return <><PageHeader title={t('title')}>{t('intro')}</PageHeader><SignInPrompt /></>;
  if (data === undefined) return <>{back}<Skeleton className="h-64" /></>;
  if (data === null) return <>{back}<EmptyState title={t('notFound.title')}>{t('notFound.body')}</EmptyState></>;
  const { item } = data;
  const act = async (p: Promise<boolean>) => { setFailed(false); if (await p) await load(); else setFailed(true); };

  if (editing) {
    return (
      <>
        {back}
        <h1 className="mb-3 font-display text-2xl">{t('form.editTitle')}</h1>
        <ItemForm initial={draftOf(item)} submitLabel={t('form.saveChanges')} onCancel={() => setEditing(false)}
          onSave={async (d) => { const r = await api.edit(item.id, d); if (r.ok) { setEditing(false); await load(); } return r; }} />
      </>
    );
  }
  const myOpen = data.requests.find((r) => r.mine && r.status === 'pending');
  return (
    <>
      {back}
      <PageHeader eyebrow={`${t(`offerBadge.${item.offer}`)} · ${t(`category.${item.category}`)}`} title={item.title}>{null}</PageHeader>
      <NoMoney />
      {item.status !== 'available' && (
        <p role="status" className="mb-4 border border-line p-3 text-sm">
          {statusText(t, item)}{item.hidden_reason ? ` ${t('status.reason', { reason: item.hidden_reason })}` : ''}
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <p className="text-sm text-muted">{t(`condition.${item.condition}`)} · {item.area}</p>
          {item.description && <p className="whitespace-pre-line">{item.description}</p>}
          {item.offer === 'swap' && item.swap_wanted && <section><h2 className="label-caps text-xs text-muted">{t('form.swapWanted')}</h2><p className="mt-1 text-sm">{item.swap_wanted}</p></section>}
          {!item.mine && item.status === 'available' && !myOpen && <RequestForm item={item} api={api} onSent={load} />}
          {!item.mine && data.requests.length > 0 && (
            <section>
              <h2 className="mb-2 font-display text-lg">{t('request.yours')}</h2>
              <RequestList requests={data.requests} owner={false} onAct={(r, a) => void act(api.decide(r.id, a))} />
            </section>
          )}
          {item.mine && (
            <section>
              <h2 className="mb-2 font-display text-lg">{t('request.inbox')}</h2>
              {data.requests.length === 0 ? <p className="text-sm text-muted">{t('request.none')}</p>
                : <RequestList requests={data.requests} owner item={item} onAct={(r, a) => void act(api.decide(r.id, a))} />}
            </section>
          )}
        </div>
        <Card className="h-fit space-y-3 p-4">
          <p className="text-sm">{t('item.listedBy', { name: item.owner.display_name, date: fmtDate(item.created_at, { month: 'short', day: 'numeric', year: 'numeric' }) })}</p>
          {!item.mine && item.owner.handle && (
            <ButtonLink to={`/members/${item.owner.handle}`} variant="secondary" className={tap}><Icon name="messages" className="size-4" />{t('item.contact', { name: item.owner.display_name })}</ButtonLink>
          )}
          <p className="text-xs text-muted">{t('item.safety')}</p>
          {item.mine && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              {!['hidden', 'given'].includes(item.status) && <Button variant="secondary" className={tap} onClick={() => setEditing(true)}>{t('owner.edit')}</Button>}
              {item.status === 'available' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(item.id, true))}><Icon name="archive" className="size-4" />{t('owner.archive')}</Button>}
              {item.status === 'archived' && <Button variant="ghost" className={tap} onClick={() => void act(api.archive(item.id, false))}>{t('owner.restore')}</Button>}
            </div>
          )}
          {data.can_hide && !item.mine && <HideControl item={item} api={api} onDone={(p) => void act(p)} />}
          {failed && <p role="alert" className="text-sm text-danger">{t('failed')}</p>}
        </Card>
      </div>
    </>
  );
}

function RequestForm({ item, api, onSent }: { item: Item; api: GearApi; onSent: () => Promise<void> }) {
  const { t } = useT(NS);
  const id = useId();
  const [message, setMessage] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lend = item.offer === 'lend';
  return (
    <Card className="p-4">
      <form className="space-y-3" aria-label={t(`request.ask.${item.offer}`)} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        const r = await api.ask(item.id, message, lend ? from : undefined, lend ? to : undefined);
        setBusy(false);
        if (r.ok) await onSent(); else setError(r.message);
      }}>
        <h2 className="font-display text-lg">{t(`request.ask.${item.offer}`)}</h2>
        {lend && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor={`${id}-f`} className="block text-sm">{t('request.from')}</label>
              <input id={`${id}-f`} type="date" required min={todayLocal()} value={from} onChange={(e) => setFrom(e.target.value)} className={`${field} ${tap}`} /></div>
            <div><label htmlFor={`${id}-t`} className="block text-sm">{t('request.to')}</label>
              <input id={`${id}-t`} type="date" required min={from || todayLocal()} value={to} onChange={(e) => setTo(e.target.value)} className={`${field} ${tap}`} /></div>
          </div>
        )}
        <div><label htmlFor={`${id}-m`} className="block text-sm">{t('request.message')}</label>
          <textarea id={`${id}-m`} required maxLength={600} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={field} /></div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" className={tap} disabled={busy}>{t('request.send')}</Button>
      </form>
    </Card>
  );
}

function RequestList({ requests, owner, item, onAct }: { requests: GearRequest[]; owner: boolean; item?: Item; onAct: (r: GearRequest, a: Action) => void }) {
  const { t } = useT(NS);
  return (
    <ul className="space-y-3">
      {requests.map((r) => (
        <li key={r.id}>
          <Card className="space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{owner ? r.requester.display_name : t('request.you')}</span>
              <span className="label-caps text-xs">{t(`requestStatus.${r.status}`)}</span>
            </div>
            {r.wanted_from && r.wanted_to && <p className="text-sm text-muted">{t('request.days', { from: day(r.wanted_from), to: day(r.wanted_to) })}</p>}
            <p className="whitespace-pre-line text-sm">{r.message}</p>
            <div className="flex flex-wrap gap-2">
              {owner && r.status === 'pending' && item?.status === 'available' && <Button size="sm" className={tap} onClick={() => onAct(r, 'accept')}>{t('request.accept')}</Button>}
              {owner && r.status === 'pending' && <Button size="sm" variant="secondary" className={tap} onClick={() => onAct(r, 'decline')}>{t('request.decline')}</Button>}
              {owner && r.status === 'accepted' && item?.status === 'lent' && <Button size="sm" variant="secondary" className={tap} onClick={() => onAct(r, 'returned')}>{t('request.returned')}</Button>}
              {owner && r.requester.handle && <ButtonLink to={`/members/${r.requester.handle}`} variant="ghost" size="sm" className={tap}>{t('request.profile')}</ButtonLink>}
              {!owner && r.status === 'pending' && <Button size="sm" variant="ghost" className={tap} onClick={() => onAct(r, 'cancel')}>{t('request.cancel')}</Button>}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function HideControl({ item, api, onDone }: { item: Item; api: GearApi; onDone: (p: Promise<boolean>) => void }) {
  const { t } = useT(NS);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const id = useId();
  if (item.status === 'hidden') return <Button variant="ghost" className={tap} onClick={() => onDone(api.hide(item.id, false))}>{t('team.show')}</Button>;
  if (!open) return <Button variant="ghost" className={tap} onClick={() => setOpen(true)}><Icon name="moderation" className="size-4" />{t('team.hide')}</Button>;
  return (
    <form className="space-y-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); onDone(api.hide(item.id, true, reason)); }}>
      <label htmlFor={id} className="block text-sm">{t('team.reason')}</label>
      <textarea id={id} required minLength={3} maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={tap}>{t('team.confirm')}</Button>
        <Button type="button" variant="secondary" className={tap} onClick={() => setOpen(false)}>{t('form.cancel')}</Button>
      </div>
    </form>
  );
}
