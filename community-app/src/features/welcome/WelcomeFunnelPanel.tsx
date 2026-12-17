/**
 * Admin, Welcome flow (Super Admin only): how far members have come through the welcome steps, as counts only, never
 * names. Signed up, agreed to the current Code of Conduct, finished their profile, finished the guided tour; and how many
 * agreed to each version of the Code. Readable while the switches are off, so the numbers can be checked first.
 */
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getWelcomeFunnel } from '@/core/conduct';
import { Card, Skeleton } from '@/design-system';
import { fmtNumber, useT } from '@/core/i18n';

export function WelcomeFunnelPanel() {
  const { t } = useT('conduct');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isPending } = useQuery({ queryKey: ['welcome-funnel', account.id, version], queryFn: () => getWelcomeFunnel(viewer) });
  if (isPending) return <Skeleton className="h-60" />;
  if (!data) return <p className="text-sm text-muted">{t('Funnel.unavailable')}</p>;
  const total = data.funnel.signedUp;
  const steps = [
    ['signedUp', data.funnel.signedUp],
    ['agreedCurrent', data.funnel.agreedCurrent],
    ['completedProfile', data.funnel.completedProfile],
    ['finishedTour', data.funnel.finishedTour],
  ] as const;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  return (
    <section aria-labelledby="welcome-funnel-h" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id="welcome-funnel-h" className="font-display text-2xl">{t('Funnel.title')}</h2>
        <p className="max-w-2xl text-sm text-muted">{t('Funnel.intro')}</p>
        {!data.on && <p className="text-sm text-tungsten">{t('Funnel.off')}</p>}
      </div>
      <ol aria-label={t('Funnel.stepsLabel')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map(([key, n]) => (
          <li key={key}>
            <Card className="h-full p-5">
              <p className="break-words text-xs uppercase tracking-wider text-muted">{t(`Funnel.steps.${key}`)}</p>
              <p className="mt-2 font-display text-4xl tabular-nums">{n === null ? '–' : fmtNumber(n)}</p>
              <p className="mt-1 text-xs text-muted">
                {n === null ? t('Funnel.notCounted') : key === 'signedUp' ? t('Funnel.everyone') : t('Funnel.percent', { percent: pct(n) })}
              </p>
            </Card>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-xl">{t('Funnel.byVersionTitle', { version: data.version })}</h3>
        {data.byVersion.length === 0 ? <p className="text-sm text-muted">{t('Funnel.noneYet')}</p> : (
          <table className="w-full max-w-md text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th scope="col" className="py-2">{t('Funnel.version')}</th><th scope="col" className="py-2 text-right">{t('Funnel.members')}</th></tr></thead>
            <tbody>
              {data.byVersion.map((v) => (
                <tr key={v.version} className="border-b border-line/60">
                  <td className="py-2">{v.version}{v.version === data.version ? ` ${t('Funnel.current')}` : ''}</td>
                  <td className="py-2 text-right tabular-nums">{fmtNumber(v.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
