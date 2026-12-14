import { useQuery } from '@tanstack/react-query';
import { getAmbassadorDashboard } from '@/core/billing';
import { fmtNumber, useT } from '@/core/i18n';
import { cents, longDate } from './billingWords';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, Card, EmptyState, PageHeader, Pill, Skeleton } from '@/design-system';

/** /ambassador: who joined through your link, who has gone quiet, and your rewards. */
export function AmbassadorPage() {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['ambassador-dashboard', viewer.member?.id, version], queryFn: () => getAmbassadorDashboard(viewer), enabled: !!viewer.member });
  if (!viewer.member) return <EmptyState page title={t('AmbassadorPage.signInFirst')} action={<ButtonLink to="/sign-in">{t('AmbassadorPage.signIn')}</ButtonLink>}>{t('AmbassadorPage.forAmbassadorsBody')}</EmptyState>;
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <EmptyState page title={t('AmbassadorPage.forAmbassadors')} action={<ButtonLink to="/settings#membership" variant="secondary">{t('AmbassadorPage.backToSettings')}</ButtonLink>}>{t('AmbassadorPage.invitedBySuperAdmin')}</EmptyState>;
  const quiet = data.referrals.filter((r) => r.quiet);
  // invite_request_credit on: the data service sends "Invited" (sign-up cards through the link), shown beside
  // "Became members" (accounts created). Off: no such count, and the stats are as before.
  const tracked = typeof data.invited === 'number';
  const paid = data.referrals.filter((r) => r.paid).length;
  const stats: (readonly [string, number])[] = tracked
    ? [['clicks', data.link?.clicks ?? 0], ['invited', data.invited ?? 0], ['becameMembers', data.referrals.length], ['paid', paid]]
    : [['clicks', data.link?.clicks ?? 0], ['joined', data.referrals.length], ['paid', paid]];
  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={data.ambassador ? t('AmbassadorBadge.label') : t('AmbassadorPage.referrals')} title={t('AmbassadorPage.title')} actions={<ButtonLink to="/settings#membership" variant="secondary">{t('ReferralCard.heading')}</ButtonLink>}>
        {t('AmbassadorPage.intro')}
      </PageHeader>
      <ul className={`grid gap-4 ${tracked ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {stats.map(([id, n]) => (
          <li key={id} data-testid={`ambassador-stat-${id}`}><Card className="p-5"><p className="break-words text-xs uppercase tracking-wider text-muted">{t(`AmbassadorPage.stats.${id}`)}</p><p className="mt-2 font-display text-4xl tabular-nums">{fmtNumber(n)}</p></Card></li>
        ))}
      </ul>
      {tracked && <p className="-mt-4 text-xs text-muted">{t('AmbassadorPage.inviteNote')}</p>}
      <Card className="p-5">
        <h2 className="font-display text-2xl">{t('AmbassadorPage.joinedThroughYou')}</h2>
        {data.referrals.length === 0 ? <p className="mt-3 text-sm text-muted">{t('AmbassadorPage.noOne')}</p> : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.referrals.map((r) => (
              <li key={r.handle + r.joinedAt} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="min-w-0 break-words">{r.name} <span className="text-muted">{t('AmbassadorPage.joinedLine', { handle: r.handle, date: longDate(r.joinedAt) })}</span></span>
                <span className="flex flex-wrap gap-2">{r.paid && <Pill tone="tungsten">{t('AmbassadorPage.paidMember')}</Pill>}{r.quiet && <Pill>{t('AmbassadorPage.quiet')}</Pill>}</span>
              </li>
            ))}
          </ul>
        )}
        {quiet.length > 0 && <p className="mt-3 text-xs text-muted">{t('AmbassadorPage.quietNote', { count: quiet.length })}</p>}
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-2xl">{t('AmbassadorPage.rewards')}</h2>
        {data.rewards.length === 0 ? <p className="mt-3 text-sm text-muted">{t('AmbassadorPage.noRewards')}</p> : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.rewards.map((w) => (
              <li key={w.createdAt + w.for} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="min-w-0 break-words">{t(w.kind === 'credit' ? 'AmbassadorPage.credit' : 'AmbassadorPage.discount', { amount: cents(w.amountCents) })} <span className="text-muted">{t('AmbassadorPage.rewardFor', { name: w.for, date: longDate(w.createdAt) })}</span></span>
                <Pill tone={w.status === 'applied' ? 'tungsten' : 'neutral'}>{t(`AmbassadorPage.rewardStatus.${w.status === 'pending' || w.status === 'applied' ? w.status : 'void'}`)}</Pill>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
