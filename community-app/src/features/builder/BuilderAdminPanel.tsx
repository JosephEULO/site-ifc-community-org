import { pathName } from '@/core/builder/pathNames';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { adjustPoints, decideReward, getBuilderBoard, reverseReward, type ApprovedReward } from '@/core/builder';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, Card, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { grantLabel, levelLabel } from './rewardLabels';

/**
 * Admin, Beta Builders (Super Admin, switch beta_builder_scorecard): everyone's points, adjusting them with a reason, and
 * the free membership time waiting for a decision. With Collective+ rewards (beta_rewards) on, approving starts the month
 * right away, never shortening a longer grant, and approved months can be reversed with a reason. With it off, approving
 * records the decision only and the time is applied by hand. Billing is never changed from here. Every change is in the
 * Audit log.
 */
export function BuilderAdminPanel() {
  const { t } = useT('builder');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['builder-board', account.id, version], queryFn: () => getBuilderBoard(viewer) });
  if (isLoading) return <Skeleton className="h-60" />;
  if (!data) return <p className="text-sm text-muted">{t('Admin.notYours')}</p>;
  return (
    <div className="flex flex-col gap-8">
      <p className="text-sm text-muted">{t('Admin.intro')}</p>
      <section aria-labelledby="builder-pending" className="flex flex-col gap-3">
        <h2 id="builder-pending" className="font-display text-2xl">{t('Admin.pendingHeading')}</h2>
        <p className="text-xs text-muted">{data.rewardsOn ? t('Steps.pendingNoteStarts') : t('Admin.pendingNote')}</p>
        {data.pending.length === 0 ? <p className="text-sm text-muted">{t('Admin.noPending')}</p> : (
          <ul className="flex flex-col gap-2">{data.pending.map((r) => <PendingRow key={r.id} reward={r} />)}</ul>
        )}
      </section>
      {data.rewardsOn && (
        <section aria-labelledby="builder-approved" className="flex flex-col gap-3">
          <h2 id="builder-approved" className="font-display text-2xl">{t('Steps.approvedHeading')}</h2>
          <p className="text-xs text-muted">{t('Steps.approvedNote')}</p>
          {data.approved.length === 0 ? <p className="text-sm text-muted">{t('Steps.noApproved')}</p> : (
            <ul className="flex flex-col gap-2">{data.approved.map((r) => <ApprovedRow key={r.id} reward={r} />)}</ul>
          )}
        </section>
      )}
      <section aria-labelledby="builder-board" className="flex flex-col gap-3">
        <h2 id="builder-board" className="font-display text-2xl">{t('Admin.boardHeading')}</h2>
        {data.board.length === 0 ? <p className="text-sm text-muted">{t('Admin.noBoard')}</p> : (
          <ul className="flex flex-col gap-2">{data.board.map((b) => <BoardRow key={b.profileId} row={b} />)}</ul>
        )}
      </section>
    </div>
  );
}

function PendingRow({ reward }: { reward: { id: string; name: string; level: string; path: string | null; months: number | null } }) {
  const { t } = useT('builder');
  const { viewer } = useViewer();
  const [note, setNote] = useState('');
  const decide = useAdminMutation((d: 'approve' | 'decline') => decideReward(viewer, reward.id, d, note.trim() || undefined));
  const what = { name: reward.name, count: reward.months ?? 0, path: pathName(reward.path) };
  return (
    <li>
      <Card className="flex flex-col gap-2 p-4">
        <p className="text-sm">{t('Admin.pendingLine', { name: reward.name, level: levelLabel(t, reward.level), count: reward.months ?? 0, path: what.path })}</p>
        <label className={labelClass}>{t('Admin.note')}
          <input className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={decide.pending} onClick={() => decide.run('approve')} aria-label={t('Admin.approveFor', what)}>{t('Admin.approve')}</Button>
          <Button type="button" variant="secondary" disabled={decide.pending} onClick={() => decide.run('decline')} aria-label={t('Admin.declineFor', what)}>{t('Admin.decline')}</Button>
        </div>
        <Errors errors={decide.errors} />
      </Card>
    </li>
  );
}

function ApprovedRow({ reward }: { reward: ApprovedReward }) {
  const { t } = useT('builder');
  const { viewer } = useViewer();
  const [reason, setReason] = useState('');
  const reverse = useAdminMutation((why: string) => reverseReward(viewer, reward.id, why), () => setReason(''));
  const what = { name: reward.name, level: levelLabel(t, reward.level), count: reward.months ?? 0, path: t(`paths.${reward.path ?? 'none'}`) };
  return (
    <li>
      <Card className="flex flex-col gap-2 p-4">
        <p className="text-sm">{t('Steps.approvedLine', what)}</p>
        <ul className="flex flex-col gap-0.5 text-xs text-muted">{reward.grants.map((g, i) => <li key={`${g.tier}-${i}`}>{grantLabel(t, g)}</li>)}</ul>
        <form className="flex flex-wrap items-end gap-2" aria-label={t('Steps.reverseFor', what)} onSubmit={(e) => { e.preventDefault(); reverse.run(reason); }}>
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs">{t('Steps.reverseReason')}
            <input className={inputClass} maxLength={300} value={reason} required onChange={(e) => setReason(e.target.value)} />
          </label>
          <Button type="submit" variant="secondary" disabled={reverse.pending || !reason.trim()}>{t('Steps.reverse')}</Button>
        </form>
        <Errors errors={reverse.errors} />
      </Card>
    </li>
  );
}

function BoardRow({ row }: { row: { profileId: string; name: string; points: number; level: string | null; hidden: boolean } }) {
  const { t } = useT('builder');
  const { viewer } = useViewer();
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const adjust = useAdminMutation((a: { points: number; reason: string }) => adjustPoints(viewer, row.profileId, a.points, a.reason), () => { setPoints(''); setReason(''); });
  return (
    <li>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium">{row.name}</p>
          <p className="text-sm text-muted tabular-nums">{t('Admin.boardLine', { count: row.points, level: row.level ? t(`levels.${row.level}`) : t('Card.noLevel') })}{row.hidden ? ` · ${t('Admin.hidden')}` : ''}</p>
        </div>
        <form className="flex flex-wrap items-end gap-2" aria-label={t('Admin.adjustFor', { name: row.name })} onSubmit={(e) => { e.preventDefault(); adjust.run({ points: Number(points), reason }); }}>
          <label className="flex flex-col gap-1 text-xs">{t('Admin.points')}
            <input className={`${inputClass} w-24`} inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value)} />
          </label>
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs">{t('Admin.reason')}
            <input className={inputClass} maxLength={300} value={reason} required onChange={(e) => setReason(e.target.value)} />
          </label>
          <Button type="submit" variant="secondary" disabled={adjust.pending || !points.trim() || !reason.trim()}>{t('Admin.adjust')}</Button>
        </form>
        <Errors errors={adjust.errors} />
      </Card>
    </li>
  );
}
