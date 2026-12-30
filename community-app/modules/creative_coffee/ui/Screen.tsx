/**
 * Creative Coffee (creative_coffee): join to be paired at random with another member for a short chat, see this round's
 * partner and mark whether you met. The Super Admin starts and closes rounds here. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { HOW, coffeeApi, type AdminState, type CoffeeApi, type CoffeeState, type Pairing, type Settings, type SettingsDraft } from '../client/api';

const NS = moduleNamespace('creative_coffee');
const tap = 'min-h-11';
const field = 'w-full border border-line bg-surface-2 p-2 text-sm';
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

export default function Screen({ api = coffeeApi }: { api?: CoffeeApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<CoffeeState | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => setData(await api.state()), [api]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  if (data === undefined) return <>{header}<Skeleton className="h-64" /></>;
  if (data === null) return <>{header}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => void load()}>{t('retry')}</Button>}>{null}</EmptyState></>;
  const act = async (p: Promise<boolean>) => { setFailed(false); if (await p) await load(); else setFailed(true); };
  const saved = async (d: SettingsDraft) => { const r = await api.save(d); if (r.ok) { setEditing(false); await load(); } return r; };

  return (
    <>
      {header}
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          {data.me && data.round && <ThisRound data={data} onMark={(id, m) => void act(api.mark(id, m))} />}
          {data.me && !data.round && <p className="text-sm">{t('round.none')}</p>}
          {data.past.length > 0 && <Past list={data.past} />}
          {!data.me && (
            <section aria-labelledby="cc-join">
              <h2 id="cc-join" className="mb-2 font-display text-xl">{t('join.title')}</h2>
              <p className="mb-3 text-sm">{t('join.body')}</p>
              <SettingsForm initial={{ how: 'either', area: '', about: '', paused: false }} submitLabel={t('join.action')} onSave={saved} />
            </section>
          )}
        </div>
        <aside className="space-y-4">
          {data.me && (editing
            ? <SettingsForm initial={data.me} submitLabel={t('settings.save')} onSave={saved} onCancel={() => setEditing(false)} />
            : <MySettings me={data.me} onEdit={() => setEditing(true)} onPause={(paused) => void act(api.save({ ...data.me!, paused }).then((r) => r.ok))} onLeave={() => void act(api.leave())} />)}
          {failed && <p role="alert" className="text-sm text-danger">{t('failed')}</p>}
          {data.can_run && <TeamPanel api={api} openRound={data.round} onChanged={load} />}
        </aside>
      </div>
    </>
  );
}

function ThisRound({ data, onMark }: { data: CoffeeState; onMark: (id: string, m: 'met' | 'missed') => void }) {
  const { t } = useT(NS);
  const round = data.round!;
  const pair = data.pair;
  const head = useId();
  return (
    <Card as="section" aria-labelledby={head} className="space-y-3 p-4 sm:p-5">
      <h2 id={head} className="font-display text-xl">{t('round.title')}</h2>
      <p className="text-sm text-muted">{t('round.dates', { from: day(round.starts_on), to: day(round.ends_on) })}</p>
      {data.me?.paused && !pair && <p className="text-sm">{t('round.paused')}</p>}
      {!data.me?.paused && !pair && <p className="text-sm">{t('round.notPaired')}</p>}
      {pair && (
        <>
          <p>{pair.partners.length > 1 ? t('round.trio') : t('round.pair')}</p>
          <ul className="space-y-3">
            {pair.partners.map((p, i) => (
              <li key={p.handle ?? i} className="border border-line p-3">
                {p.gone ? <p className="text-sm text-muted">{t('partner.gone')}</p> : (
                  <>
                    <p className="font-medium">{p.display_name}</p>
                    <p className="text-sm text-muted">{t(`how.${p.how ?? 'either'}`)}{p.area ? ` · ${p.area}` : ''}</p>
                    {p.about && <p className="mt-1 text-sm">{t('partner.about', { about: p.about })}</p>}
                    {p.handle && <ButtonLink to={`/members/${p.handle}`} variant="secondary" size="sm" className={`${tap} mt-2`}><Icon name="messages" className="size-4" />{t('partner.message', { name: p.display_name })}</ButtonLink>}
                  </>
                )}
              </li>
            ))}
          </ul>
          <div role="group" aria-label={t('mark.label')} className="flex flex-wrap gap-2">
            {(['met', 'missed'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={pair.mark === m} onClick={() => onMark(pair.id, m)}
                className={`${tap} inline-flex items-center gap-2 border px-4 text-sm ${pair.mark === m ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten'}`}>
                {m === 'met' && <Icon name="check" className="size-4" />}{t(`mark.${m}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">{t('round.tip')}</p>
        </>
      )}
    </Card>
  );
}

function Past({ list }: { list: Pairing[] }) {
  const { t } = useT(NS);
  return (
    <section>
      <h2 className="mb-2 font-display text-lg">{t('past.title')}</h2>
      <ul className="space-y-2 text-sm">
        {list.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-2">
            <span>{p.partners.map((x) => (x.gone ? t('partner.goneShort') : x.display_name)).join(', ')}</span>
            <span className="text-muted">{day(p.starts_on)}{p.mark ? ` · ${t(`mark.${p.mark}`)}` : ''}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MySettings({ me, onEdit, onPause, onLeave }: { me: Settings; onEdit: () => void; onPause: (paused: boolean) => void; onLeave: () => void }) {
  const { t } = useT(NS);
  const [leaving, setLeaving] = useState(false);
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-display text-lg">{t('settings.title')}</h2>
      <p className="text-sm">{me.paused ? t('settings.pausedNow') : t('settings.inNow')}</p>
      <p className="text-sm text-muted">{t(`how.${me.how}`)}{me.area ? ` · ${me.area}` : ''}</p>
      {me.about && <p className="text-sm">{t('partner.about', { about: me.about })}</p>}
      <div className="flex flex-wrap gap-2 pt-2">
        <Button variant="secondary" size="sm" className={tap} onClick={onEdit}>{t('settings.edit')}</Button>
        <Button variant="ghost" size="sm" className={tap} onClick={() => onPause(!me.paused)}>{me.paused ? t('settings.resume') : t('settings.pause')}</Button>
        {!leaving && <Button variant="ghost" size="sm" className={tap} onClick={() => setLeaving(true)}>{t('settings.leave')}</Button>}
      </div>
      {leaving && (
        <div className="space-y-2 border-t border-line pt-2">
          <p className="text-sm">{t('settings.leaveSure')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className={tap} onClick={onLeave}>{t('settings.leaveYes')}</Button>
            <Button size="sm" variant="secondary" className={tap} onClick={() => setLeaving(false)}>{t('settings.cancel')}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function SettingsForm({ initial, submitLabel, onSave, onCancel }: {
  initial: SettingsDraft; submitLabel: string; onSave: (d: SettingsDraft) => Promise<{ ok: boolean; message?: string }>; onCancel?: () => void;
}) {
  const { t } = useT(NS);
  const id = useId();
  const [d, setD] = useState<SettingsDraft>({ how: initial.how, area: initial.area, about: initial.about, paused: initial.paused });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="p-4">
      <form className="space-y-3" aria-label={submitLabel} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        const r = await onSave(d);
        setBusy(false);
        if (!r.ok) setError(r.message ?? t('failed'));
      }}>
        <fieldset>
          <legend className="text-sm">{t('form.how')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {HOW.map((h) => (
              <label key={h} className={`${tap} flex items-center gap-2 border border-line px-3 text-sm`}>
                <input type="radio" name={`${id}-how`} value={h} checked={d.how === h} onChange={() => setD({ ...d, how: h })} />{t(`how.${h}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div><label htmlFor={`${id}-a`} className="block text-sm">{t('form.area')}</label>
          <input id={`${id}-a`} maxLength={80} value={d.area} aria-describedby={`${id}-ah`} onChange={(e) => setD({ ...d, area: e.target.value })} className={`${field} ${tap}`} />
          <p id={`${id}-ah`} className="mt-1 text-xs text-muted">{t('form.areaHint')}</p></div>
        <div><label htmlFor={`${id}-b`} className="block text-sm">{t('form.about')}</label>
          <textarea id={`${id}-b`} maxLength={300} rows={3} value={d.about} placeholder={t('form.aboutHint')} onChange={(e) => setD({ ...d, about: e.target.value })} className={field} /></div>
        <p className="text-xs text-muted">{t('form.shared')}</p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={tap} disabled={busy}>{submitLabel}</Button>
          {onCancel && <Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('settings.cancel')}</Button>}
        </div>
      </form>
    </Card>
  );
}

function TeamPanel({ api, openRound, onChanged }: { api: CoffeeApi; openRound: CoffeeState['round']; onChanged: () => Promise<void> }) {
  const { t } = useT(NS);
  const id = useId();
  const [stats, setStats] = useState<AdminState | null | undefined>(undefined);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setStats(await api.admin()), [api]);
  useEffect(() => { void load(); }, [load]);
  return (
    <Card as="section" aria-labelledby={`${id}-h`} className="space-y-3 p-4">
      <h2 id={`${id}-h`} className="font-display text-lg">{t('team.title')}</h2>
      {stats === undefined && <Skeleton className="h-16" />}
      {stats && <p className="text-sm">{t('team.counts', { members: stats.members, paused: stats.paused })}</p>}
      {openRound ? (
        <Button variant="secondary" className={tap} onClick={async () => { setError(null); if (await api.closeRound(openRound.id)) { await onChanged(); await load(); } else setError(t('failed')); }}>{t('team.close')}</Button>
      ) : (
        <form className="space-y-2" aria-label={t('team.start')} onSubmit={async (e) => {
          e.preventDefault();
          setError(null); setSaid(null);
          const r = await api.startRound(from, to);
          if (!r.ok) { setError(r.message); return; }
          setSaid(t('team.started', { groups: r.value.groups, unpaired: r.value.unpaired }));
          await onChanged(); await load();
        }}>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><label htmlFor={`${id}-f`} className="block text-sm">{t('team.from')}</label>
              <input id={`${id}-f`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${field} ${tap}`} /></div>
            <div><label htmlFor={`${id}-t`} className="block text-sm">{t('team.to')}</label>
              <input id={`${id}-t`} type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${field} ${tap}`} /></div>
          </div>
          <p className="text-xs text-muted">{t('team.datesHint')}</p>
          <Button type="submit" className={tap}>{t('team.start')}</Button>
        </form>
      )}
      {said && <p role="status" className="text-sm text-tungsten">{said}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {stats && stats.rounds.length > 0 && (
        <ul className="space-y-1 text-xs text-muted">
          {stats.rounds.map((r) => <li key={r.id}>{t('team.roundLine', { from: day(r.starts_on), groups: r.groups, met: r.met, unpaired: r.unpaired })}{r.status === 'open' ? ` · ${t('team.open')}` : ''}</li>)}
        </ul>
      )}
    </Card>
  );
}
