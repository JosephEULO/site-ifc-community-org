/**
 * Casting alerts (casting_alerts): the member says what casting calls they want to hear about (kinds of role and production,
 * a place, remote, union, paid only) and gets a notification, with its push unless they turn it off, when a new call
 * matches. Pause, change or stop at any time; the last alerts are listed below. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { alertsApi, type Alert, type AlertPage, type AlertsApi, type Recent, type UnionChoice } from '../client/api';

const NS = moduleNamespace('casting_alerts');
const tap = 'min-h-11';
const box = 'size-5 accent-[var(--color-tungsten)]';

function Checks({ legend, all, picked, label, onChange }: { legend: string; all: string[]; picked: string[]; label: (k: string) => string; onChange: (next: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {all.map((k) => (
          <label key={k} className={`${tap} inline-flex items-center gap-2 border border-line px-3 text-sm`}>
            <input type="checkbox" className={box} checked={picked.includes(k)} onChange={(e) => onChange(e.target.checked ? [...picked, k] : picked.filter((x) => x !== k))} />
            {label(k)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className={`${tap} flex items-center gap-3 text-sm`}>
      <input type="checkbox" className={box} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** A signed-out visitor: what this is, and the usual ways in (joining is by invitation). No member data is asked for. */
export function Guest({ ns }: { ns: string }) {
  const { t } = useT(ns);
  return (
    <EmptyState title={t('guest.title')} action={(
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/join" className="min-h-11">{t('guest.invite')}</ButtonLink>
        <ButtonLink to="/sign-in" variant="secondary" className="min-h-11">{t('guest.signIn')}</ButtonLink>
      </div>
    )}>{t('guest.body')}</EmptyState>
  );
}

export default function Screen({ api = alertsApi }: { api?: AlertsApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const placeId = useId();
  const [page, setPage] = useState<AlertPage | null | undefined>(undefined);
  const [draft, setDraft] = useState<Alert | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [saved, setSaved] = useState<'saved' | 'stopped' | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [p, r] = await Promise.all([api.load(), api.recent()]);
    setPage(p);
    setDraft(p ? (p.alert ?? p.empty) : null);
    setRecent(r);
  }, [api]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro', { cap: page?.choices.daily_cap ?? 10 })}</PageHeader>;
  if (!signedIn) return <>{header}<Guest ns={NS} /></>;
  if (page === undefined) return <>{header}<Skeleton className="h-72" /></>;
  if (page === null || !draft) return <>{header}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setPage(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState></>;
  const set = (patch: Partial<Alert>) => { setSaved(null); setDraft({ ...draft, ...patch }); };
  const save = async () => {
    setBusy(true); setErrors([]);
    const r = await api.save(draft);
    setBusy(false);
    if (!r.ok) { setErrors(r.error.errors); return; }
    setPage({ ...page, alert: r.value.alert });
    setDraft(r.value.alert);
    setSaved('saved');
  };
  const stop = async () => {
    setBusy(true); setErrors([]);
    const r = await api.stop();
    setBusy(false);
    if (!r.ok) { setErrors(r.error.errors); return; }
    setPage({ ...page, alert: null });
    setDraft(page.empty);
    setSaved('stopped');
  };
  return (
    <>
      {header}
      <Card className="p-4 sm:p-6">
        <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <p className="text-sm text-muted">{page.alert ? (page.alert.paused ? t('statePaused') : t('stateOn')) : t('stateNone')}</p>
          <Checks legend={t('roleKinds')} all={page.choices.role_kinds} picked={draft.role_kinds} label={(k) => t(`kind.${k}`)} onChange={(role_kinds) => set({ role_kinds })} />
          <Checks legend={t('productions')} all={page.choices.production_types} picked={draft.production_types} label={(k) => t(`production.${k}`)} onChange={(production_types) => set({ production_types })} />
          <p className="-mt-3 text-xs text-muted">{t('noneMeansAny')}</p>
          <div className="space-y-2">
            <label htmlFor={placeId} className="block text-sm font-medium">{t('place')}</label>
            <input id={placeId} value={draft.place} maxLength={page.choices.place_max} onChange={(e) => set({ place: e.target.value })} placeholder={t('placeHint')}
              className={`${tap} w-full max-w-md border border-line bg-[var(--color-input)] px-3 text-sm focus:border-tungsten focus:outline-none`} />
            <Toggle checked={draft.include_remote} onChange={(include_remote) => set({ include_remote })}>{t('remote')}</Toggle>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('union')}</legend>
            <div className="flex flex-wrap gap-2">
              {page.choices.union_status.map((u: UnionChoice) => (
                <label key={u} className={`${tap} inline-flex items-center gap-2 border border-line px-3 text-sm`}>
                  <input type="radio" name="union" className={box} checked={draft.union_status === u} onChange={() => set({ union_status: u })} />
                  {t(`unionChoice.${u}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <Toggle checked={draft.paid_only} onChange={(paid_only) => set({ paid_only })}>{t('paidOnly')}</Toggle>
            <Toggle checked={draft.push} onChange={(push) => set({ push })}>{t('push')}</Toggle>
            {page.alert && <Toggle checked={draft.paused} onChange={(paused) => set({ paused })}>{t('pause')}</Toggle>}
          </div>
          {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {saved && <p role="status" className="text-sm text-tungsten">{saved === 'saved' ? t('saved') : t('stopped')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className={tap} disabled={busy}>{page.alert ? t('saveChanges') : t('start')}</Button>
            {page.alert && <Button type="button" variant="ghost" className={tap} disabled={busy} onClick={() => void stop()}>{t('stop')}</Button>}
          </div>
          <p className="text-xs text-muted">{t('emailLater')}</p>
        </form>
      </Card>
      <section aria-labelledby="recent-alerts" className="mt-8">
        <h2 id="recent-alerts" className="font-display text-2xl">{t('recent')}</h2>
        {recent.length === 0 ? <p className="mt-2 text-sm text-muted">{t('recentNone')}</p> : (
          <ul className="mt-3 space-y-2">
            {recent.map((r) => (
              <li key={r.call_id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line py-2">
                <Link to={`/casting/${r.call_id}`} className={`${tap} inline-flex items-center text-tungsten hover:underline`}>{r.title}</Link>
                <span className="text-sm text-muted">{[r.remote ? t('remoteShort') : r.location, r.paid ? t('paid') : null, fmtDate(r.alerted_at, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
