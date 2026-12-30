/**
 * Profile › Availability (availability_calendar): the member marks date ranges as Available or Booked, and Creator and
 * Studio members find Actors & Crew free on given dates. The data service tidies the list (merges overlaps, Booked wins,
 * ended ranges drop off); this page shows what it saved. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useLevel, useT, useViewer, type LevelRule } from '@/core/public';
import { availabilityApi, type AvailabilityApi, type Person, type Range, type RangeState } from '../client/api';

const NS = moduleNamespace('availability_calendar');
const tap = 'min-h-11';
const SEARCH_RULE: LevelRule = { kind: 'pick', tiers: ['filmmaker', 'studio'], below: 'locked' };
const MINE: LevelRule = { kind: 'pick', tiers: ['talent', 'filmmaker', 'studio'], below: 'view' };
/** A day (YYYY-MM-DD) in the member's language, without slipping a day in their time zone. */
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric', year: 'numeric' });
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const field = 'min-h-11 w-full border border-line bg-surface px-3 text-sm text-text';

export default function Screen({ api = availabilityApi }: { api?: AvailabilityApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const canSearch = useLevel(SEARCH_RULE) === 'full';
  const canEdit = useLevel(MINE) === 'full';
  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  return (
    <>
      {header}
      <div className="space-y-8">
        <MyCalendar api={api} canEdit={canEdit} />
        {canSearch && <FindFree api={api} />}
      </div>
    </>
  );
}

function MyCalendar({ api, canEdit }: { api: AvailabilityApi; canEdit: boolean }) {
  const { t } = useT(NS);
  const [ranges, setRanges] = useState<Range[] | null | undefined>(undefined);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const load = useCallback(async () => setRanges(canEdit ? await api.mine() : []), [api, canEdit]);
  useEffect(() => { void load(); }, [load]);

  const save = async (next: Range[]) => {
    setSaved(false);
    const r = await api.save(next);
    if (r.ok) { setRanges(r.ranges); setErrors([]); setSaved(true); } else setErrors(r.errors);
  };

  return (
    <section aria-labelledby="avail-mine">
      <h2 id="avail-mine" className="mb-3 font-display text-xl">{t('mine.title')}</h2>
      {ranges === undefined && <Skeleton className="h-32" />}
      {ranges === null && (
        <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setRanges(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>
      )}
      {ranges && (
        <div className="space-y-4">
          {ranges.length === 0 ? <p className="text-sm text-muted">{t('mine.empty')}</p> : (
            <ul className="space-y-2" aria-label={t('mine.list')}>
              {ranges.map((r, i) => (
                <li key={`${r.state}-${r.starts_on}-${i}`} className="flex flex-wrap items-center justify-between gap-3 border border-line px-4 py-2">
                  <span className="min-w-0 break-words text-sm">
                    <span className={`me-2 label-caps text-xs ${r.state === 'available' ? 'text-tungsten' : 'text-muted'}`}>{t(`state.${r.state}`)}</span>
                    {r.starts_on === r.ends_on ? day(r.starts_on) : t('mine.range', { from: day(r.starts_on), to: day(r.ends_on) })}
                    {r.note && <span className="ms-2 text-muted">{r.note}</span>}
                  </span>
                  {canEdit && <Button variant="secondary" className={tap} onClick={() => void save(ranges.filter((_, k) => k !== i))}
                    aria-label={t('mine.removeOne', { dates: t('mine.range', { from: day(r.starts_on), to: day(r.ends_on) }) })}>{t('mine.remove')}</Button>}
                </li>
              ))}
            </ul>
          )}
          {canEdit && <AddRange onAdd={(r) => void save([...ranges, r])} />}
          {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {saved && <p role="status" className="text-sm text-muted">{t('mine.saved')}</p>}
          <p className="text-xs text-muted">{t('mine.rules')}</p>
        </div>
      )}
    </section>
  );
}

function AddRange({ onAdd }: { onAdd: (r: Range) => void }) {
  const { t } = useT(NS);
  const id = useId();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [state, setState] = useState<RangeState>('available');
  const [note, setNote] = useState('');
  return (
    <Card className="p-4">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault();
        if (!from) return;
        onAdd({ starts_on: from, ends_on: to || from, state, note });
        setFrom(''); setTo(''); setNote('');
      }}>
        <label className="text-sm" htmlFor={`${id}-from`}>{t('add.from')}
          <input id={`${id}-from`} type="date" required min={todayLocal()} value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
        </label>
        <label className="text-sm" htmlFor={`${id}-to`}>{t('add.to')}
          <input id={`${id}-to`} type="date" min={from || todayLocal()} value={to} onChange={(e) => setTo(e.target.value)} className={field} />
        </label>
        <fieldset className="text-sm">
          <legend>{t('add.state')}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(['available', 'booked'] as const).map((s) => (
              <label key={s} className={`${tap} inline-flex items-center gap-2 border px-3 ${state === s ? 'border-tungsten text-tungsten' : 'border-line'}`}>
                <input type="radio" name={`${id}-state`} value={s} checked={state === s} onChange={() => setState(s)} />{t(`state.${s}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="text-sm" htmlFor={`${id}-note`}>{t('add.note')}
          <input id={`${id}-note`} type="text" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
        <div className="sm:col-span-2"><Button type="submit" className={tap}>{t('add.save')}</Button></div>
      </form>
    </Card>
  );
}

function FindFree({ api }: { api: AvailabilityApi }) {
  const { t } = useT(NS);
  const id = useId();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [side, setSide] = useState<'' | 'actors' | 'crew'>('');
  const [people, setPeople] = useState<Person[] | undefined>(undefined);
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <section aria-labelledby="avail-find">
      <h2 id="avail-find" className="mb-1 font-display text-xl">{t('find.title')}</h2>
      <p className="mb-3 text-sm text-muted">{t('find.intro')}</p>
      <form className="grid gap-3 sm:grid-cols-4" onSubmit={async (e) => {
        e.preventDefault();
        const r = await api.search(from, to || from, side || undefined);
        if (r.ok) { setPeople(r.people); setErrors([]); } else { setPeople(undefined); setErrors(r.errors); }
      }}>
        <label className="text-sm" htmlFor={`${id}-from`}>{t('add.from')}
          <input id={`${id}-from`} type="date" required min={todayLocal()} value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
        </label>
        <label className="text-sm" htmlFor={`${id}-to`}>{t('add.to')}
          <input id={`${id}-to`} type="date" min={from || todayLocal()} value={to} onChange={(e) => setTo(e.target.value)} className={field} />
        </label>
        <label className="text-sm" htmlFor={`${id}-side`}>{t('find.side')}
          <select id={`${id}-side`} value={side} onChange={(e) => setSide(e.target.value as '' | 'actors' | 'crew')} className={field}>
            <option value="">{t('find.both')}</option>
            <option value="actors">{t('find.actors')}</option>
            <option value="crew">{t('find.crew')}</option>
          </select>
        </label>
        <div className="flex items-end"><Button type="submit" className={tap}>{t('find.search')}</Button></div>
      </form>
      {errors.length > 0 && <ul role="alert" className="mt-3 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {people && (people.length === 0 ? <p className="mt-4 text-sm text-muted">{t('find.none')}</p> : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2" aria-label={t('find.results')}>
          {people.map((p) => (
            <li key={p.profile_id} className="border border-line px-4 py-3">
              <Link to={`/members/${p.handle}`} className={`${tap} inline-flex items-center font-medium hover:text-tungsten`}>{p.display_name}</Link>
              {p.headline && <p className="break-words text-sm text-muted">{p.headline}</p>}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
