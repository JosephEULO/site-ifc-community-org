/**
 * Film Resources (FRES-001; owner, Dec 23, 2026: "Lets build this out New, and very useful to filmmakers"): locations, gear,
 * studios, festivals, film offices, grants, classes, meetup spots and deals. Nearest first, from the place on the reader's
 * own profile. Members add listings; the team approves them here.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, canModerate, fmtDate, isSuperAdmin, moduleNamespace, useT, useViewer } from '@/core/public';
import { api as live, KINDS, type Api, type Kind, type Listing } from '../client/api';
import { ListingForm } from './ListingForm';

type IconName = Parameters<typeof Icon>[0]['name'];
const ICONS: Record<Kind, IconName> = { location: 'pin', gear: 'camera', studio: 'bulb', festival: 'film', film_office: 'clipboard', grant: 'dollar', class: 'podium', meetup: 'users', deal: 'spark' };
type View = 'all' | 'mine' | 'team';
const kindFromAddress = (): Kind | null => { const k = new URLSearchParams(window.location.search).get('kind'); return KINDS.find((x) => x === k) ?? null; };

export default function Screen({ api = live }: { api?: Api }) {
  const { t } = useT(moduleNamespace('film_resources'));
  const { viewer } = useViewer();
  const team = canModerate(viewer);
  const [view, setView] = useState<View>('all');
  const [kind, setKind] = useState<Kind | null>(kindFromAddress);
  const [nearOnly, setNearOnly] = useState(false);
  const [rows, setRows] = useState<Listing[] | null | undefined>(undefined);
  const [form, setForm] = useState<{ listing?: Listing } | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => { setRows(await api[view]()); }, [api, view]);
  useEffect(() => { let on = true; setRows(undefined); void api[view]().then((r) => { if (on) setRows(r); }); return () => { on = false; }; }, [api, view]);

  const act = async (run: Promise<{ ok: true } | { ok: false; errors: string[] }>, done: string) => {
    const r = await run;
    setNote(r.ok ? done : r.errors[0] ?? t('screen.failed'));
    if (r.ok) await load();
  };
  const shown = (rows ?? []).filter((r) => (!kind || r.kind === kind) && (!nearOnly || r.near > 0 || r.reach === 'everyone'));
  const chip = (on: boolean) => `inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm transition ${on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2'}`;

  return (
    <PageHeader title={t('screen.title')}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="max-w-2xl text-text/85">{t('screen.intro')}</p>
          <Button type="button" onClick={() => { setNote(''); setForm({}); }}>{t('screen.add')}</Button>
        </div>
        {form && <ListingForm key={form.listing?.id ?? 'new'} listing={form.listing} kind={kind ?? undefined} api={api} onCancel={() => setForm(null)}
          onDone={(status) => { setForm(null); setNote(status === 'pending' ? t('screen.waiting') : t('screen.saved')); void load(); }} />}
        <p role="status" className={note ? 'text-sm font-medium text-tungsten' : 'sr-only'}>{note}</p>

        <div role="group" aria-label={t('screen.kinds')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
          <button type="button" aria-pressed={!kind} className={chip(!kind)} onClick={() => setKind(null)}>{t('screen.allKinds')}</button>
          {KINDS.map((k) => <button key={k} type="button" aria-pressed={kind === k} className={chip(kind === k)} onClick={() => setKind(k)}><Icon name={ICONS[k]} className="size-4 shrink-0" />{t(`kinds.${k}`)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {(['all', 'mine', ...(team ? ['team' as const] : [])] as View[]).map((v) => <button key={v} type="button" aria-pressed={view === v} className={chip(view === v)} onClick={() => setView(v)}>{t(`views.${v}`)}</button>)}
          {view === 'all' && viewer.member?.location && <label className="ms-auto flex items-center gap-2"><input type="checkbox" checked={nearOnly} onChange={(e) => setNearOnly(e.target.checked)} />{t('screen.nearOnly')}</label>}
        </div>

        {rows === undefined ? <Skeleton className="h-64" /> : rows === null ? <p role="alert">{t('screen.failed')}</p> : shown.length === 0 ? (
          <EmptyState title={t('screen.none')}>{t('screen.noneBody')}</EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((r) => (
              <li key={r.id}>
                <Card as="article" className="flex h-full flex-col gap-3 p-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-tungsten">
                    <Icon name={ICONS[r.kind]} className="size-5 shrink-0" />{t(`kinds.${r.kind}`)}
                    {r.status !== 'approved' && <span className="ms-auto rounded-full bg-surface-2 px-2 py-0.5 text-text">{t(`status.${r.status}`)}</span>}
                  </div>
                  <h2 className="break-words font-display text-xl leading-tight">{r.title}</h2>
                  <p className="text-sm text-text/80">{[r.reach === 'everyone' ? t('reach.everyone') : r.place, r.price].filter(Boolean).join(' • ')}</p>
                  {r.deadline && <p className="text-sm font-semibold">{t('screen.by', { date: fmtDate(`${r.deadline}T12:00:00`, { month: 'long', day: 'numeric', year: 'numeric' }) })}</p>}
                  {r.details && <p className="whitespace-pre-line break-words text-sm text-text/85">{r.details}</p>}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {r.link && <a href={r.link} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-sm font-medium text-tungsten hover:underline">{t('screen.website')}<span className="sr-only">: {r.title}</span></a>}
                    {r.owner && !r.mine && <ButtonLink to={`/members/${r.owner.handle}`} variant="ghost">{t('screen.contact', { name: r.owner.name })}</ButtonLink>}
                  </div>
                  {(r.mine || team) && (
                    <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                      {team && r.status !== 'approved' && <Button type="button" aria-label={t('actions.approveLabel', { title: r.title })} onClick={() => void act(api.setStatus(r.id, 'approved'), t('screen.saved'))}>{r.status === 'pending' ? t('actions.approve') : t('actions.restore')}</Button>}
                      {team && r.status === 'pending' && <Button type="button" variant="ghost" aria-label={t('actions.declineLabel', { title: r.title })} onClick={() => void act(api.setStatus(r.id, 'declined'), t('screen.saved'))}>{t('actions.decline')}</Button>}
                      <Button type="button" variant="ghost" aria-label={t('actions.editLabel', { title: r.title })} onClick={() => { setNote(''); setForm({ listing: r }); }}>{t('actions.edit')}</Button>
                      {r.status !== 'archived' && <Button type="button" variant="ghost" aria-label={t('actions.archiveLabel', { title: r.title })} onClick={() => void act(api.setStatus(r.id, 'archived'), t('screen.archived'))}>{t('actions.archive')}</Button>}
                      {isSuperAdmin(viewer) && r.status === 'archived' && <Button type="button" variant="ghost" aria-label={t('actions.deleteLabel', { title: r.title })} onClick={() => { if (window.confirm(t('actions.deleteSure', { title: r.title }))) void act(api.remove(r.id), t('screen.saved')); }}>{t('actions.delete')}</Button>}
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-text/75">{t('screen.safety')}</p>
      </div>
    </PageHeader>
  );
}
