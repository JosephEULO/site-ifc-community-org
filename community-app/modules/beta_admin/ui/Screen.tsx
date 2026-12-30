/**
 * The Pilot desk (beta_admin, /admin/pilot-desk): the Super Admin's one page for the pilot program. Confirm bug reports
 * and say how serious they are, name a Tester of the Phase for each testing phase, announce bug bash weekends, and
 * approve or decline the months of Collective+ members have earned. Every rule lives in the data service; this page
 * only shows and asks. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Button, Card, EmptyState, PageHeader, Skeleton, fmtDate, fmtDateTime, isSuperAdmin, moduleNamespace, useT, useViewer } from '@/core/public';
import { deskApi, type Bug, type BugBash, type Desk, type DeskApi, type DeskPhase, type Done, type Level, type PhaseId, type Triage } from '../client/api';

const NS = moduleNamespace('beta_admin');
const tap = 'min-h-11';
const LEVELS: Level[] = ['minor', 'major', 'critical'];
/** A day (YYYY-MM-DD) in the reader's language, without slipping a day in their time zone. */
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

interface Loaded { desk: Desk | null; reports: Bug[] | null; bashes: BugBash[] | null }

export default function Screen({ api = deskApi }: { api?: DeskApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const allowed = isSuperAdmin(viewer);
  const [data, setData] = useState<Loaded | undefined>(undefined);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const [desk, reports, bashes] = await Promise.all([api.desk(), api.reports(), api.bugBashes()]);
    setData({ desk, reports, bashes });
  }, [api]);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);

  /** Runs one change, says how it went, and reloads the desk. */
  const act = async (run: () => Promise<Done>, okText: string) => {
    const r = await run();
    setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? t('failed') });
    await load();
  };

  const header = <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>;
  if (!allowed) return <>{header}<EmptyState title={t('onlyAdmin.title')}>{t('onlyAdmin.body')}</EmptyState></>;
  if (data === undefined) return <>{header}<Skeleton className="h-64" /></>;
  return (
    <>
      {header}
      <p role="status" aria-live="polite" className={`mb-6 text-sm ${message?.ok === false ? 'text-danger' : 'text-muted'}`}>{message?.text ?? ''}</p>
      <div className="space-y-8">
        <Reports reports={data.reports} act={act} api={api} />
        <Testers desk={data.desk} act={act} api={api} />
        <BugBashes bashes={data.bashes} act={act} api={api} />
        <Months desk={data.desk} act={act} api={api} />
      </div>
    </>
  );
}

type Act = (run: () => Promise<Done>, okText: string) => Promise<void>;

function Section({ id, title, intro, children }: { id: string; title: string; intro: string; children: React.ReactNode }) {
  return (
    <Card as="section" aria-labelledby={id} className="p-5">
      <h2 id={id} className="font-display text-2xl">{title}</h2>
      <p className="mb-4 mt-1 text-sm text-muted">{intro}</p>
      {children}
    </Card>
  );
}

function Failed() {
  const { t } = useT(NS);
  return <p className="text-sm text-danger">{t('loadFailed')}</p>;
}

// Bug reports ------------------------------------------------------------------------------------------------------

function Reports({ reports, act, api }: { reports: Bug[] | null; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const id = useId();
  return (
    <Section id={id} title={t('reports.title')} intro={t('reports.intro')}>
      {reports === null && <Failed />}
      {reports?.length === 0 && <p className="text-sm text-muted">{t('reports.none')}</p>}
      <ul className="space-y-4">
        {reports?.map((b) => <Report key={b.id} bug={b} act={act} api={api} />)}
      </ul>
    </Section>
  );
}

function Report({ bug, act, api }: { bug: Bug; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const [level, setLevel] = useState<Level>(bug.severity === 'blocks_me' || bug.severity === 'annoying' ? 'major' : 'minor');
  const [helpful, setHelpful] = useState(false);
  const levelId = useId();
  const triage = (k: Triage) => act(() => api.triage(bug.id, k, k === 'confirmed' ? level : null, k === 'confirmed' && helpful), t(`reports.done.${k}`));
  return (
    <li className="border-t border-line pt-4">
      <p className="text-text">{bug.what_happened}</p>
      <p className="mt-1 text-xs text-muted">
        {t('reports.meta', { who: bug.reporter_name ?? t('reports.someone'), when: fmtDateTime(bug.created_at), device: bug.device || t('reports.noDevice') })}
      </p>
      {bug.steps && <p className="mt-2 whitespace-pre-line text-sm text-muted">{bug.steps}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label htmlFor={levelId} className="text-sm">{t('reports.level')}</label>
        <select id={levelId} value={level} onChange={(e) => setLevel(e.target.value as Level)} className={`${tap} rounded border border-line bg-surface-2 px-3 text-sm`}>
          {LEVELS.map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}
        </select>
        <label className={`${tap} inline-flex items-center gap-2 text-sm`}>
          <input type="checkbox" checked={helpful} onChange={(e) => setHelpful(e.target.checked)} className="h-5 w-5" />
          {t('reports.helpful')}
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className={tap} onClick={() => void triage('confirmed')}>{t('reports.confirm')}</Button>
        <Button variant="secondary" className={tap} onClick={() => void triage('not_a_bug')}>{t('reports.notABug')}</Button>
        <Button variant="secondary" className={tap} onClick={() => void triage('spam')}>{t('reports.spam')}</Button>
      </div>
    </li>
  );
}

// Tester of the Phase ----------------------------------------------------------------------------------------------

function Testers({ desk, act, api }: { desk: Desk | null; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const id = useId();
  return (
    <Section id={id} title={t('testers.title')} intro={t('testers.intro')}>
      {desk === null && <Failed />}
      {desk && !desk.rewards_on && <p className="mb-4 text-sm text-muted">{t('testers.rewardsOff')}</p>}
      <ul className="space-y-4">
        {desk?.phases.map((p) => <PhaseRow key={p.id} phase={p} rewardsOn={desk.rewards_on} act={act} api={api} />)}
      </ul>
    </Section>
  );
}

function PhaseRow({ phase, rewardsOn, act, api }: { phase: DeskPhase; rewardsOn: boolean; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const [pick, setPick] = useState(phase.candidates[0]?.profile_id ?? '');
  const [note, setNote] = useState('');
  const pickId = useId();
  const noteId = useId();
  const name = t(`phase.${phase.id}`);
  return (
    <li className="border-t border-line pt-4">
      <h3 className="text-lg">{t('testers.phase', { name, from: day(phase.starts_on), to: day(phase.ends_on) })}</h3>
      {phase.tester ? (
        <div className="mt-2">
          <p className="text-text">{t('testers.named', { who: phase.tester.name })}{phase.tester.note ? ` · ${phase.tester.note}` : ''}</p>
          <p className="text-sm text-muted">{t(`month.${phase.tester.month ?? 'none'}`)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {phase.tester.month === null && rewardsOn && (
              <Button className={tap} onClick={() => void act(() => api.giveMonth(phase.id), t('testers.monthGiven', { who: phase.tester!.name }))}>{t('testers.giveMonth')}</Button>
            )}
            <Button variant="secondary" className={tap} onClick={() => void act(() => api.clear(phase.id), t('testers.cleared', { name }))}>{t('testers.clear')}</Button>
          </div>
        </div>
      ) : phase.candidates.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('testers.noCandidates')}</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={pickId} className="block text-sm">{t('testers.pick')}</label>
            <select id={pickId} value={pick} onChange={(e) => setPick(e.target.value)} className={`${tap} rounded border border-line bg-surface-2 px-3 text-sm`}>
              {phase.candidates.map((c) => <option key={c.profile_id} value={c.profile_id}>{t('testers.candidate', { who: c.name, points: c.points })}</option>)}
            </select>
          </div>
          <div className="min-w-48 flex-1">
            <label htmlFor={noteId} className="block text-sm">{t('testers.note')}</label>
            <input id={noteId} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`${tap} w-full rounded border border-line bg-surface-2 px-3 text-sm`} />
          </div>
          <Button className={tap} disabled={!pick} onClick={() => void act(() => api.name(phase.id as PhaseId, pick, note), t('testers.namedDone', { name }))}>{t('testers.name')}</Button>
        </div>
      )}
    </li>
  );
}

// Bug bashes ------------------------------------------------------------------------------------------------------

/** The coming Saturday 00:00 to Monday 00:00 in the reader's time zone, as values for datetime-local inputs. */
export function nextWeekend(now = new Date()): { starts: string; ends: string } {
  const sat = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((6 - now.getDay() + 7) % 7 || 7));
  const mon = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 2);
  const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T00:00`;
  return { starts: local(sat), ends: local(mon) };
}

function BugBashes({ bashes, act, api }: { bashes: BugBash[] | null; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const id = useId();
  const [when, setWhen] = useState(() => nextWeekend());
  const [label, setLabel] = useState('');
  const startId = useId();
  const endId = useId();
  const labelId = useId();
  const live = bashes?.filter((b) => !b.cancelled_at && Date.parse(b.ends_at) > Date.now()) ?? [];
  return (
    <Section id={id} title={t('bashes.title')} intro={t('bashes.intro')}>
      {bashes === null && <Failed />}
      {bashes && live.length === 0 && <p className="text-sm text-muted">{t('bashes.none')}</p>}
      <ul className="space-y-2">
        {live.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <span className="text-sm">{t('bashes.row', { label: b.label || t('bashes.untitled'), from: fmtDateTime(b.starts_at), to: fmtDateTime(b.ends_at) })}</span>
            <Button variant="secondary" className={tap} onClick={() => void act(() => api.cancelBugBash(b.id), t('bashes.cancelled'))}>{t('bashes.cancel')}</Button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={startId} className="block text-sm">{t('bashes.starts')}</label>
          <input id={startId} type="datetime-local" value={when.starts} onChange={(e) => setWhen({ ...when, starts: e.target.value })} className={`${tap} rounded border border-line bg-surface-2 px-3 text-sm`} />
        </div>
        <div>
          <label htmlFor={endId} className="block text-sm">{t('bashes.ends')}</label>
          <input id={endId} type="datetime-local" value={when.ends} onChange={(e) => setWhen({ ...when, ends: e.target.value })} className={`${tap} rounded border border-line bg-surface-2 px-3 text-sm`} />
        </div>
        <div className="min-w-48 flex-1">
          <label htmlFor={labelId} className="block text-sm">{t('bashes.label')}</label>
          <input id={labelId} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} className={`${tap} w-full rounded border border-line bg-surface-2 px-3 text-sm`} />
        </div>
        <Button className={tap} onClick={() => void act(() => api.addBugBash(new Date(when.starts).toISOString(), new Date(when.ends).toISOString(), label), t('bashes.added'))}>
          {t('bashes.add')}
        </Button>
      </div>
    </Section>
  );
}

// Months waiting for approval --------------------------------------------------------------------------------------

function Months({ desk, act, api }: { desk: Desk | null; act: Act; api: DeskApi }) {
  const { t } = useT(NS);
  const id = useId();
  return (
    <Section id={id} title={t('months.title')} intro={t('months.intro')}>
      {desk === null && <Failed />}
      {desk && !desk.rewards_on && <p className="text-sm text-muted">{t('months.off')}</p>}
      {desk?.rewards_on && desk.pending.length === 0 && <p className="text-sm text-muted">{t('months.none')}</p>}
      <ul className="space-y-2">
        {desk?.pending.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <span className="text-sm">
              {t('months.row', { who: m.name, what: rewardName(t, m.level), months: m.months })}
              {m.path ? ` · ${t(`path.${m.path}`)}` : ` · ${t('months.noPath')}`}
            </span>
            <span className="flex gap-2">
              <Button className={tap} onClick={() => void act(() => api.decide(m.id, 'approve'), t('months.approved', { who: m.name }))}>{t('months.approve')}</Button>
              <Button variant="secondary" className={tap} onClick={() => void act(() => api.decide(m.id, 'decline'), t('months.declined', { who: m.name }))}>{t('months.decline')}</Button>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

type T = (k: string, o?: Record<string, unknown>) => string;
/** A month's name: a step, a bonus step, every phase or Tester of the Phase. */
export function rewardName(t: T, level: string): string {
  const step = /^step_(\d+)$/.exec(level);
  if (step) return t('reward.step', { n: Number(step[1]) });
  const bonus = /^bonus_(\d+)$/.exec(level);
  if (bonus) return t('reward.bonus', { n: Number(bonus[1]) });
  return t(`reward.${level === 'every_phase' || level === 'tester_of_phase' ? level : 'other'}`);
}
