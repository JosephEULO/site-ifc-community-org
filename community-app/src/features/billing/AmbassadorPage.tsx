import { useQuery } from '@tanstack/react-query';
import { getAmbassadorDashboard, money, shortDate } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, Card, EmptyState, PageHeader, Pill, Skeleton } from '@/design-system';

/** /ambassador: who joined through your link, who has gone quiet, and your rewards. */
export function AmbassadorPage() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['ambassador-dashboard', viewer.member?.id, version], queryFn: () => getAmbassadorDashboard(viewer), enabled: !!viewer.member });
  if (!viewer.member) return <EmptyState page title="Sign in first" action={<ButtonLink to="/sign-in">Sign in</ButtonLink>}>This page is for Ambassadors.</EmptyState>;
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <EmptyState page title="For Ambassadors" action={<ButtonLink to="/settings#membership" variant="secondary">Back to Settings</ButtonLink>}>The Super Admin invites members into the Ambassador program.</EmptyState>;
  const quiet = data.referrals.filter((r) => r.quiet);
  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={data.ambassador ? 'Ambassador' : 'Referrals'} title="Your referrals" actions={<ButtonLink to="/settings#membership" variant="secondary">Your referral link</ButtonLink>}>
        Who joined through your link, who might like a hello, and the rewards you’ve earned. Referrals never give anyone Lab access, a tier or a role.
      </PageHeader>
      <ul className="grid gap-4 sm:grid-cols-3">
        {[['Clicks', data.link?.clicks ?? 0], ['Joined', data.referrals.length], ['Went on to pay', data.referrals.filter((r) => r.paid).length]].map(([label, n]) => (
          <li key={label}><Card className="p-5"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-2 font-display text-4xl tabular-nums">{n}</p></Card></li>
        ))}
      </ul>
      <Card className="p-5">
        <h2 className="font-display text-2xl">Joined through you</h2>
        {data.referrals.length === 0 ? <p className="mt-3 text-sm text-muted">No one yet. Share your link from Settings, Membership.</p> : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.referrals.map((r) => (
              <li key={r.handle + r.joinedAt} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>{r.name} <span className="text-muted">@{r.handle} · joined {shortDate(r.joinedAt)}</span></span>
                <span className="flex gap-2">{r.paid && <Pill tone="tungsten">Paid member</Pill>}{r.quiet && <Pill>Quiet lately</Pill>}</span>
              </li>
            ))}
          </ul>
        )}
        {quiet.length > 0 && <p className="mt-3 text-xs text-muted">{quiet.length} of them {quiet.length === 1 ? 'hasn’t' : 'haven’t'} posted in 30 days. A quick hello helps.</p>}
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-2xl">Rewards</h2>
        {data.rewards.length === 0 ? <p className="mt-3 text-sm text-muted">You earn one when someone you referred makes their first payment.</p> : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.rewards.map((w) => (
              <li key={w.createdAt + w.for} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>{w.kind === 'credit' ? 'Membership credit' : 'Discount'} of {money(w.amountCents)} <span className="text-muted">for {w.for} · {shortDate(w.createdAt)}</span></span>
                <Pill tone={w.status === 'applied' ? 'tungsten' : 'neutral'}>{w.status === 'pending' ? 'Pending' : w.status === 'applied' ? 'Applied' : 'Void'}</Pill>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
