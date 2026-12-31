/**
 * Pilot HQ › Leaderboard (beta_leaderboard): six tabs of who is testing most, with cheers (beta_leaderboard_cheers) when
 * they are on: one a day, earning no points. Names, points and cheers only. A member can leave the leaderboard (the same
 * setting as Top Builders). Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, fmtNumber, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { TABS, boardApi, type Board, type BoardApi, type Row, type TabId } from '../client/api';

const NS = moduleNamespace('beta_leaderboard');
const tap = 'min-h-11';
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

/** The Pilot HQ tab row, with Leaderboard. */
export function HqTabs({ current }: { current: 'to-test' | 'scorecard' | 'leaderboard' }) {
  const { t } = useT(NS);
  const tabs = [
    ...(isSwitchOn('beta_to_test') ? [{ id: 'to-test', to: '/beta-hq/to-test', label: t('hq.toTest') }] : []),
    { id: 'scorecard', to: '/beta-hq/scorecard', label: t('hq.scorecard') },
    { id: 'leaderboard', to: '/beta-hq/leaderboard', label: t('hq.leaderboard') },
  ];
  return (
    <nav aria-label={t('hq.tabs')} className="mb-6 flex flex-wrap gap-2 border-b border-line">
      {tabs.map((tab) => (
        <Link key={tab.id} to={tab.to} aria-current={tab.id === current ? 'page' : undefined}
          className={`${tap} -mb-px inline-flex items-center border-b-2 px-4 text-sm ${tab.id === current ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text'}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export default function Screen({ api = boardApi }: { api?: BoardApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [tab, setTab] = useState<TabId>('phase');
  const [data, setData] = useState<Board | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => setData(await api.board(tab)), [api, tab]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const act = async (run: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    setBusy(true);
    const r = await run();
    setNote(r.ok ? done : (r.message || t('failed')));
    if (r.ok) await load();
    setBusy(false);
  };

  const header = <PageHeader eyebrow={t('hq.eyebrow')} title={t('hq.title')}>{t('hq.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  return (
    <>
      {header}
      <HqTabs current="leaderboard" />
      <div role="tablist" aria-label={t('tabs')} className="mb-4 flex flex-wrap gap-2">
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { if (id !== tab) { setData(undefined); setNote(null); setTab(id); } }}
            className={`${tap} border px-3 text-sm ${tab === id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text'}`}>
            {t(`tab.${id}`)}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted">{t(`about.${tab}`)}</p>
      {note && <p role="status" className="mb-4 text-sm">{note}</p>}
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setData(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>}
      {data && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <Card as="section" aria-labelledby="board-heading" className="p-5">
            <h2 id="board-heading" className="font-display text-xl">{t(`tab.${data.tab}`)}</h2>
            {data.tab === 'phase' && data.phase && <p className="mt-1 text-sm text-muted">{t('phaseDates', { name: t(`phase.${data.phase.id}`), from: day(data.phase.starts_on), to: day(data.phase.ends_on) })}</p>}
            {!data.counts && <p className="mt-3 text-sm">{t('notYet')}</p>}
            {data.counts && data.tab === 'phase' && !data.phase && <p className="mt-3 text-sm">{t('noPhase')}</p>}
            {data.counts && (data.tab !== 'phase' || data.phase) && data.rows.length === 0 && <p className="mt-3 text-sm">{t('empty')}</p>}
            {data.rows.length > 0 && (
              <ol className="mt-3 divide-y divide-line" data-testid="board">
                {data.rows.map((r) => <BoardRow key={r.profile_id} row={r} data={data} busy={busy}
                  onCheer={() => act(() => api.cheer(r.profile_id), t('cheered', { name: r.name }))} />)}
              </ol>
            )}
          </Card>
          <div className="space-y-4">
            <Card as="section" aria-labelledby="board-you" className="p-5">
              <h2 id="board-you" className="font-display text-xl">{t('you.heading')}</h2>
              <p className="mt-2 text-sm">{data.hidden ? t('you.hidden') : data.me ? t('you.place', { rank: data.me.rank, points: fmtNumber(data.me.points) }) : t('you.notYet')}</p>
              <Button variant="secondary" className={`${tap} mt-3`} disabled={busy}
                onClick={() => act(() => api.setHidden(!data.hidden), data.hidden ? t('you.backDone') : t('you.leaveDone'))}>
                {data.hidden ? t('you.back') : t('you.leave')}
              </Button>
            </Card>
            {data.cheers_on && (
              <Card as="section" aria-labelledby="board-cheers" className="p-5">
                <h2 id="board-cheers" className="font-display text-xl">{t('cheers.heading')}</h2>
                <p className="mt-2 text-sm">{data.cheered_today ? t('cheers.today', { name: data.cheered_today.name }) : t('cheers.none')}</p>
                <p className="mt-1 text-xs text-muted">{t('cheers.rules')}</p>
                {data.cheered_today && (
                  <Button variant="secondary" className={`${tap} mt-3`} disabled={busy} onClick={() => act(() => api.takeBack(), t('cheers.takenBack'))}>{t('cheers.takeBack')}</Button>
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function BoardRow({ row, data, busy, onCheer }: { row: Row; data: Board; busy: boolean; onCheer: () => void }) {
  const { t } = useT(NS);
  const canCheer = data.cheers_on && !row.me && !data.cheered_today && !data.hidden;
  const cheeredThem = data.cheered_today?.profile_id === row.profile_id;
  return (
    <li className={`flex min-h-11 items-start gap-3 py-2 sm:items-center ${row.me ? 'text-tungsten' : ''}`}>
      <span className="w-8 shrink-0 pt-2 text-right font-display text-lg sm:pt-0" aria-label={t('rank', { rank: row.rank })}>{row.rank}</span>
      {/* On a phone the name gets the whole line and the points and Cheer sit under it; side by side from sm up. */}
      <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <span className="min-w-0 break-words sm:flex-1">
        {row.handle ? <Link to={`/members/${row.handle}`} className="inline-flex min-h-11 items-center hover:underline">{row.name}</Link> : <span className="inline-flex min-h-11 items-center">{row.name}</span>}
        {row.me && <span className="ml-2 text-xs">{t('youTag')}</span>}
      </span>
      <span className="flex flex-wrap items-center gap-3">
      <span className="shrink-0 text-sm" data-testid="row-points">{t('points', { count: row.points, n: fmtNumber(row.points) })}</span>
      {data.cheers_on && (
        <span className="flex shrink-0 items-center gap-1">
          <span className="text-xs text-muted" aria-label={t('cheers.count', { count: row.cheers ?? 0 })}>
            <Icon name="applause" className="inline size-4" /> {fmtNumber(row.cheers ?? 0)}
          </span>
          {canCheer && <Button variant="secondary" className={`${tap} px-3`} disabled={busy} onClick={onCheer} aria-label={t('cheers.cheerName', { name: row.name })}>{t('cheers.cheer')}</Button>}
          {cheeredThem && <span className="text-xs text-tungsten">{t('cheers.yours')}</span>}
        </span>
      )}
      </span>
      </span>
    </li>
  );
}
