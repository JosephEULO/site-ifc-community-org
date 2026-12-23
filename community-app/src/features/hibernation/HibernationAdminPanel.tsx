import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getHibernationBoard, setExempt, wakeMember, type HibernationRow } from '@/core/hibernation';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, Card, Skeleton } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/**
 * Admin, Hibernation (Super Admin, switch account_hibernation): the rule, how many members are hibernated, warned and
 * exempt, and for each one Wake, Exempt or Stop exempting (a reason is required to exempt). Every change is in the Audit
 * log. Staff accounts are never hibernated.
 */
export function HibernationAdminPanel() {
  const { t } = useT('hibernation');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['hibernation-board', account.id, version], queryFn: () => getHibernationBoard(viewer) });
  if (isLoading) return <Skeleton className="h-60" />;
  if (!data) return <p className="text-sm text-muted">{t('Admin.notYours')}</p>;
  const lists = [
    { id: 'hibernated', rows: data.hibernated },
    { id: 'warned', rows: data.warned },
    { id: 'exempt', rows: data.exempt },
  ] as const;
  return (
    <div className="flex flex-col gap-8">
      <p className="text-sm text-muted">{t('Admin.intro', { days: data.inactiveDays, warn: data.warnDays })}</p>
      <dl className="grid grid-cols-3 gap-3" aria-label={t('Admin.countsLabel')}>
        {(['hibernated', 'warned', 'exempt'] as const).map((k) => (
          <div key={k} className="flex flex-col border border-line p-3">
            <dt className="text-xs text-muted">{t(`Admin.counts.${k}`)}</dt>
            <dd className="font-display text-2xl tabular-nums">{data.counts[k]}</dd>
          </div>
        ))}
      </dl>
      {lists.map((l) => (
        <section key={l.id} aria-labelledby={`hibernation-${l.id}`} className="flex flex-col gap-3">
          <h2 id={`hibernation-${l.id}`} className="font-display text-2xl">{t(`Admin.headings.${l.id}`)}</h2>
          {l.rows.length === 0 ? <p className="text-sm text-muted">{t('Admin.none')}</p> : (
            <ul className="flex flex-col gap-2">{l.rows.map((r) => <MemberRow key={r.profileId} row={r} list={l.id} />)}</ul>
          )}
        </section>
      ))}
    </div>
  );
}

function MemberRow({ row, list }: { row: HibernationRow; list: 'hibernated' | 'warned' | 'exempt' }) {
  const { t } = useT('hibernation');
  const { viewer } = useViewer();
  const [reason, setReason] = useState('');
  const wake = useAdminMutation(() => wakeMember(viewer, row.profileId));
  const exempt = useAdminMutation((on: boolean) => setExempt(viewer, row.profileId, on, reason), () => setReason(''));
  const exempting = list !== 'exempt';
  return (
    <li>
      <Card className="flex flex-col gap-3 p-4">
        <p className="font-medium">{row.name}{row.handle ? <span className="text-sm text-muted"> <bdi dir="ltr">@{row.handle}</bdi></span> : null}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs">{t('Admin.reason')}
            <input className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <Button type="button" variant="secondary" disabled={exempt.pending || !reason.trim()} onClick={() => exempt.run(exempting)}
            aria-label={t(exempting ? 'Admin.exemptFor' : 'Admin.unexemptFor', { name: row.name })}>{t(exempting ? 'Admin.exempt' : 'Admin.unexempt')}</Button>
          {list !== 'exempt' && (
            <Button type="button" disabled={wake.pending} onClick={() => wake.run(undefined)} aria-label={t('Admin.wakeFor', { name: row.name })}>{t('Admin.wake')}</Button>
          )}
        </div>
        <Errors errors={[...wake.errors, ...exempt.errors]} />
      </Card>
    </li>
  );
}
