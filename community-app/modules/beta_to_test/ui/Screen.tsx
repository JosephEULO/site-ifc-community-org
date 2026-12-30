/**
 * Pilot HQ › To test (beta_to_test): the things to try in a testing phase, answered per kind of device with It works,
 * Found a problem (and an optional note) or Skip. Points come from the data service (the ledger's rules); this page only
 * shows them. The Super Admin also adds, changes and retires items here. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, isSignedIn, isSuperAdmin, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { toTestApi, type Answer, type Device, type Item, type ItemDraft, type PhaseId, type ToTestApi, type ToTestList } from '../client/api';

const NS = moduleNamespace('beta_to_test');
const DEVICES: Device[] = ['desktop', 'tablet', 'mobile'];
const DEVICE_KEY = 'ifc.pilot.device';
const tap = 'min-h-11';

/** The device a member last said they test on, else a guess from the screen's width. */
export function startingDevice(width = typeof window === 'undefined' ? 1280 : window.innerWidth): Device {
  try {
    const saved = window.localStorage.getItem(DEVICE_KEY);
    if (saved === 'desktop' || saved === 'tablet' || saved === 'mobile') return saved;
  } catch { /* private mode */ }
  return width < 640 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop';
}
/** A day (YYYY-MM-DD) shown in the member's language, without slipping a day in their time zone. */
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

/** The tabs at the top of Pilot HQ (the same row as on My scorecard). */
function HqTabs({ current }: { current: 'to-test' | 'scorecard' }) {
  const { t } = useT(NS);
  const tabs = [{ id: 'to-test', to: '/beta-hq/to-test', label: t('hq.toTest') }, { id: 'scorecard', to: '/beta-hq/scorecard', label: t('hq.scorecard') }] as const;
  return (
    <nav aria-label={t('hq.tabs')} className="mb-6 flex gap-2 border-b border-line">
      {tabs.map((tab) => (
        <Link key={tab.id} to={tab.to} aria-current={tab.id === current ? 'page' : undefined}
          className={`${tap} -mb-px inline-flex items-center border-b-2 px-4 text-sm ${tab.id === current ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text'}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export default function Screen({ api = toTestApi }: { api?: ToTestApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [phase, setPhase] = useState<PhaseId | undefined>(undefined);
  const [data, setData] = useState<ToTestList | null | undefined>(undefined);
  const [device, setDeviceState] = useState<Device>(() => startingDevice());
  const setDevice = (d: Device) => {
    setDeviceState(d);
    try { window.localStorage.setItem(DEVICE_KEY, d); } catch { /* private mode */ }
  };
  const load = useCallback(async () => setData(await api.list(phase)), [api, phase]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('hq.eyebrow')} title={t('hq.title')}>{t('hq.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  return (
    <>
      {header}
      <HqTabs current="to-test" />
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && (
        <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setData(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>
      )}
      {data && (() => {
        // A phase that hasn't started shows its list, but takes answers only from its first day (the data service refuses earlier).
        const opensOn = data.phase.starts_on > new Date().toISOString().slice(0, 10) ? data.phase.starts_on : null;
        return (
        <div className="space-y-6">
          <PhasePicker data={data} onPick={(p) => { setData(undefined); setPhase(p); }} />
          <DevicePicker device={device} onPick={setDevice} />
          <p className="text-sm" aria-live="polite">
            <span className="text-text">{t('summary', { done: data.done[device], total: data.total, device: t(`device.${device}A`) })}</span>
            {' · '}
            <span className="text-muted">{opensOn ? t('opens', { date: day(opensOn) }) : data.points_on ? t('today', { used: data.used_today, cap: data.daily_cap }) : t('notYet')}</span>
          </p>
          {data.items.length === 0 && <EmptyState title={t('empty.title')}>{t('empty.body')}</EmptyState>}
          <ol className="space-y-4">
            {data.items.map((item) => (
              <li key={item.id}>
                <ItemCard item={item} device={device} pointsOn={data.points_on} opensOn={opensOn} api={api} canEdit={data.can_edit && isSuperAdmin(viewer)} onChanged={load} />
              </li>
            ))}
          </ol>
          {data.can_edit && isSuperAdmin(viewer) && <AddItem phase={data.phase.id} api={api} onAdded={load} />}
        </div>
        );
      })()}
    </>
  );
}

function PhasePicker({ data, onPick }: { data: ToTestList; onPick: (p: PhaseId) => void }) {
  const { t } = useT(NS);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div role="group" aria-label={t('phase.pick')} className="flex flex-wrap gap-2">
      {data.phases.map((p, i) => {
        const on = p.id === data.phase.id;
        const now = p.starts_on <= today && today <= p.ends_on;
        return (
          <button key={p.id} type="button" aria-pressed={on} onClick={() => onPick(p.id)}
            className={`${tap} flex flex-col items-start justify-center border px-3 py-1.5 text-left text-sm ${on ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-text hover:border-tungsten'}`}>
            <span className="font-medium">{i + 1}. {t(`phase.${p.id}`)}{now && <span className="ml-2 label-caps text-xs">{t('phase.now')}</span>}</span>
            <span className="text-xs text-muted">{t('phase.dates', { from: day(p.starts_on), to: day(p.ends_on) })}</span>
          </button>
        );
      })}
    </div>
  );
}

function DevicePicker({ device, onPick }: { device: Device; onPick: (d: Device) => void }) {
  const { t } = useT(NS);
  const label = useId();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span id={label} className="text-sm text-muted">{t('device.pick')}</span>
      <div role="radiogroup" aria-labelledby={label} className="flex flex-wrap gap-2">
        {DEVICES.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={d === device} onClick={() => onPick(d)}
            className={`${tap} min-w-11 border px-4 text-sm ${d === device ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten'}`}>
            {d === device && <Icon name="check" className="mr-1 inline size-4" />}{t(`device.${d}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function ItemCard({ item, device, pointsOn, opensOn = null, api, canEdit, onChanged }: { item: Item; device: Device; pointsOn: boolean; opensOn?: string | null; api: ToTestApi; canEdit: boolean; onChanged: () => void }) {
  const { t } = useT(NS);
  const mine = item.mine[device];
  const [answer, setAnswer] = useState<Answer | null>(mine?.answer ?? null);
  const [note, setNote] = useState(mine?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const noteId = useId();
  useEffect(() => { setAnswer(item.mine[device]?.answer ?? null); setNote(item.mine[device]?.note ?? ''); setSaid(null); setFailed(false); }, [device, item]);

  const send = async (a: Answer, withNote = note) => {
    setBusy(true); setFailed(false);
    const r = await api.answer(item.id, device, a, a === 'problem' ? withNote : '');
    setBusy(false);
    if (!r) { setFailed(true); return; }
    setAnswer(r.answer);
    const parts = [t(`saved.${r.answer}`)];
    if (r.points > 0) parts.push(t('saved.points', { count: r.points }));
    if (r.phase_done) parts.push(t('saved.phaseDone', { device: t(`device.${device}A`) }));
    setSaid(parts.join(' '));
  };

  if (editing) return <ItemForm initial={{ title: item.title, steps: item.steps, link: item.link ?? '' }} onCancel={() => setEditing(false)} onSave={async (d) => { const ok = await api.edit(item.id, d); if (ok) { setEditing(false); onChanged(); } return ok; }} />;

  return (
    <Card as="article" className={`p-4 sm:p-5 ${item.retired ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-display text-xl">{item.title}{item.retired && <span className="ml-2 label-caps text-xs text-muted">{t('admin.retired')}</span>}</h2>
        {item.link && <Link to={item.link} className={`${tap} inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('open')}<Icon name="arrow" className="size-4" /></Link>}
      </div>
      {item.steps && <p className="mt-1 whitespace-pre-line text-sm text-muted">{item.steps}</p>}
      <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted">
        {pointsOn && item.untested_on.includes(device) && <span className="text-tungsten">{t('untested', { device: t(`device.${device}A`) })}</span>}
        {item.testers > 0 && <span>{t('testers', { count: item.testers })}</span>}
      </p>
      {!item.retired && opensOn && <p className="mt-3 text-sm text-muted">{t('answer.opens', { date: day(opensOn) })}</p>}
      {!item.retired && !opensOn && (
        <div role="group" aria-label={t('answer.group', { title: item.title })} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(['works', 'problem', 'skip'] as const).map((a) => (
            <button key={a} type="button" aria-pressed={answer === a} disabled={busy}
              onClick={() => (a === 'problem' ? setAnswer('problem') : void send(a))}
              className={`${tap} inline-flex items-center justify-center gap-2 border px-3 text-sm disabled:opacity-60 ${answer === a ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten'}`}>
              <Icon name={a === 'works' ? 'check' : a === 'problem' ? 'warning' : 'arrow'} className="size-4" />{t(`answer.${a}`)}
            </button>
          ))}
        </div>
      )}
      {answer === 'problem' && !item.retired && !opensOn && (
        <div className="mt-3 space-y-2">
          <label htmlFor={noteId} className="block text-sm">{t('note.label')}</label>
          <textarea id={noteId} value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} aria-describedby={`${noteId}-hint`}
            className="w-full border border-line bg-surface-2 p-2 text-sm" />
          <p id={`${noteId}-hint`} className="text-xs text-muted">{t('note.hint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button className={tap} disabled={busy} onClick={() => void send('problem')}>{t('note.save')}</Button>
            <ButtonLink to="/report-bug" variant="secondary" className={tap}>{t('note.report')}</ButtonLink>
          </div>
        </div>
      )}
      {said && <p role="status" className="mt-2 text-sm text-tungsten">{said}</p>}
      {failed && <p role="alert" className="mt-2 text-sm text-danger">{t('failed')}</p>}
      {isSwitchOn('beta_to_test_comments') && !item.retired && (
        <Link to={`/beta-hq/to-test/${encodeURIComponent(item.id)}`} className={`${tap} mt-2 inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>
          <Icon name="comment" className="size-4" />{t('comments')}
        </Link>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          <Button variant="ghost" size="sm" className={tap} onClick={() => setEditing(true)}>{t('admin.edit')}</Button>
          <Button variant="ghost" size="sm" className={tap} onClick={async () => { if (await api.retire(item.id, !item.retired)) onChanged(); }}>{item.retired ? t('admin.restore') : t('admin.retire')}</Button>
        </div>
      )}
    </Card>
  );
}

function ItemForm({ initial, onSave, onCancel }: { initial: ItemDraft; onSave: (d: ItemDraft) => Promise<boolean>; onCancel: () => void }) {
  const { t } = useT(NS);
  const [d, setD] = useState(initial);
  const [failed, setFailed] = useState(false);
  const id = useId();
  const field = 'w-full border border-line bg-surface-2 p-2 text-sm';
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setFailed(!(await onSave(d))); }}>
        <div><label htmlFor={`${id}-t`} className="block text-sm">{t('admin.title')}</label><input id={`${id}-t`} required maxLength={120} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} className={`${field} ${tap}`} /></div>
        <div><label htmlFor={`${id}-s`} className="block text-sm">{t('admin.steps')}</label><textarea id={`${id}-s`} maxLength={1200} rows={3} value={d.steps} onChange={(e) => setD({ ...d, steps: e.target.value })} className={field} /></div>
        <div><label htmlFor={`${id}-l`} className="block text-sm">{t('admin.link')}</label><input id={`${id}-l`} maxLength={200} value={d.link} onChange={(e) => setD({ ...d, link: e.target.value })} className={`${field} ${tap}`} /></div>
        {failed && <p role="alert" className="text-sm text-danger">{t('admin.failed')}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" className={tap}>{t('admin.save')}</Button><Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('admin.cancel')}</Button></div>
      </form>
    </Card>
  );
}

function AddItem({ phase, api, onAdded }: { phase: PhaseId; api: ToTestApi; onAdded: () => void }) {
  const { t } = useT(NS);
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t('admin.heading')} className="border-t border-line pt-4">
      {open
        ? <ItemForm initial={{ title: '', steps: '', link: '' }} onCancel={() => setOpen(false)} onSave={async (d) => { const ok = await api.add(phase, d); if (ok) { setOpen(false); onAdded(); } return ok; }} />
        : <Button variant="secondary" className={tap} onClick={() => setOpen(true)}><Icon name="plus" className="size-4" />{t('admin.add')}</Button>}
    </section>
  );
}

