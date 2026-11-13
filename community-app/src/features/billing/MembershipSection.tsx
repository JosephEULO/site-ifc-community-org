import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import {
  BILLING_IS_DEMO, completeDemoCheckout, createReferralLink, demoPortalAction, getBillingSummary, getCheckoutPlan, getMyReferralLink, getTierPlans,
  money, openBillingPortal, PREVIEW_STRIPE_LABEL, referralUrl, revokeReferralLink, shortDate, standing, startCheckout, tierName, trialWords,
  type BillingSummary, type CheckoutPlan, type DemoPortalAction, type PaidTierId, type TierPlan,
} from '@/core/billing';
import { TIERS, tierRank } from '@/core/membership/tiers';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, MockBadge, Pill } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { Section } from '@/features/settings/SettingsParts';

/** Settings, Membership: your tier, upgrading (with a trial or a code), Manage billing, and your referral link. */
export function MembershipSection({ memberId }: { memberId: string }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const summary = useQuery({ queryKey: ['billing-summary', memberId, version], queryFn: () => getBillingSummary(viewer) });
  const plans = useQuery({ queryKey: ['tier-plans', version], queryFn: getTierPlans });
  const [choosing, setChoosing] = useState<TierPlan | null>(null);
  const [portal, setPortal] = useState(false);
  const portalOpen = useAdminMutation(() => openBillingPortal(viewer), (r) => (r.kind === 'redirect' ? window.location.assign(r.url) : setPortal(true)));

  const s = summary.data;
  const tier = TIERS.find((t) => t.id === (s?.tier ?? 'community'))!;
  const included = TIERS.slice(0, tierRank(tier.id) + 1).flatMap((t) => t.unlocks);
  const paying = !!s?.subscription && s.source === 'stripe';
  const badge = BILLING_IS_DEMO ? <MockBadge>Preview: nothing is charged</MockBadge> : undefined;

  return (
    <Section anchor="membership" title="Membership" description="Your tier and what it includes. Each tier includes everything below it." badge={badge}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display text-3xl text-tungsten">{tier.name}</p>
        <p className="text-sm text-muted">{tier.price}</p>
      </div>
      {s && <p className="text-sm" data-testid="membership-standing">{standing(s)}</p>}
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2" aria-label="Included in your tier">
        {included.map((item) => <li key={item} className="flex items-center gap-2"><span aria-hidden className="size-1.5 rounded-full bg-tungsten" />{item}</li>)}
      </ul>

      {paying ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button type="button" variant="secondary" onClick={() => portalOpen.run(undefined)} disabled={portalOpen.pending}>Manage billing</Button>
          <p className="text-xs text-muted">Change tier, update your card, see invoices or cancel, on Stripe’s secure page.</p>
          <Errors errors={portalOpen.errors} />
        </div>
      ) : (
        plans.data && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-sm font-medium">{s?.tier === 'community' ? 'Upgrade' : 'Choose a paid plan'}</p>
            <ul className="grid gap-3 sm:grid-cols-2">
              {plans.data.map((p) => {
                const current = s?.tier === p.tier;
                return (
                  <li key={p.tier} className={clsx('flex flex-col gap-2 border p-4', current ? 'border-tungsten bg-tungsten-soft' : 'border-line')}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{tierName(p.tier)}</span>
                      <span className="text-sm tabular-nums text-muted">{money(p.priceCents)}/mo</span>
                    </div>
                    {p.trialDays > 0 && s?.trialAvailable && <Pill tone="tungsten">{trialWords(p.trialDays)}</Pill>}
                    <Button type="button" variant={current ? 'secondary' : 'primary'} onClick={() => setChoosing(p)} aria-label={`Choose ${tierName(p.tier)}`}>
                      {current ? 'Pay for this tier' : 'Choose'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      )}

      <ReferralCard summary={s ?? null} />
      <p className="text-xs text-muted">Indie Film Lab is separate from every tier: Lab access always needs Joseph's approval. Paying for a tier, a trial, a code or a referral never opens the Lab.</p>
      {choosing && <CheckoutDialog plan={choosing} onClose={() => setChoosing(null)} />}
      {portal && s && <DemoPortal summary={s} onClose={() => setPortal(false)} />}
    </Section>
  );
}

function CheckoutDialog({ plan, onClose }: { plan: TierPlan; onClose: () => void }) {
  const { viewer } = useViewer();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<CheckoutPlan | null>(null);
  const [checkErrors, setCheckErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<CheckoutPlan | null>(null);
  const start = useAdminMutation(() => startCheckout(viewer, plan.tier, code || null), (r) => (r.kind === 'redirect' ? window.location.assign(r.url) : setDemo(r.plan)));
  const pay = useAdminMutation(() => completeDemoCheckout(viewer, plan.tier, code || null), () => onClose());
  const shown = preview ?? null;

  async function checkCode() {
    const r = await getCheckoutPlan(viewer, plan.tier, code || null);
    if (r.ok) { setPreview(r.value); setCheckErrors([]); } else { setPreview(null); setCheckErrors(r.errors); }
  }

  return (
    <AdminDialog title={`${tierName(plan.tier)} membership`} description={`${money(plan.priceCents)} a month. Cancel any time from Manage billing.`} onClose={onClose}>
      {demo ? (
        <div className="mt-6 flex flex-col gap-4">
          <p className="text-sm"><MockBadge>Demo checkout</MockBadge></p>
          <p className="text-sm">{PREVIEW_STRIPE_LABEL}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Plan</dt><dd>{tierName(demo.tier)}, {money(demo.priceCents)}/mo</dd>
            <dt className="text-muted">Trial</dt><dd>{demo.trialDays > 0 ? `${demo.trialDays} days free, then monthly` : 'None: charged today'}</dd>
            {demo.code?.valid && <><dt className="text-muted">Code</dt><dd>{demo.code.code}</dd></>}
          </dl>
          <Errors errors={pay.errors} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => pay.run(undefined)} disabled={pay.pending}>{demo.trialDays > 0 ? 'Start free trial (demo)' : 'Pay (demo)'}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-4">
          {plan.trialDays > 0 && <p className="text-sm">{trialWords(plan.trialDays)} if you haven’t had one before. Stripe keeps your card and charges {money(plan.priceCents)} when it ends; you’ll get an email 3 days before.</p>}
          <div className="flex flex-col gap-2">
            <label className={labelClass}>Discount code (optional)
              <span className="flex gap-2">
                <input className={inputClass} value={code} onChange={(e) => { setCode(e.target.value); setPreview(null); }} autoComplete="off" />
                <Button type="button" variant="secondary" onClick={checkCode} disabled={!code.trim()}>Check</Button>
              </span>
            </label>
            <Errors errors={checkErrors} />
            {shown?.code?.valid && (
              <p className="text-sm text-tungsten" role="status">
                {shown.code.percentOff != null ? `${shown.code.percentOff}% off` : `${money(shown.code.amountOffCents ?? 0)} off`}
                {shown.code.addsToSpaces > 0 ? `, and it adds you to ${shown.code.addsToSpaces} Space${shown.code.addsToSpaces === 1 ? '' : 's'} once you’ve paid` : ''}. A code skips the free trial.
              </p>
            )}
          </div>
          <Errors errors={start.errors} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => start.run(undefined)} disabled={start.pending}>Continue to payment</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Not now</Button>
          </div>
          <p className="text-xs text-muted">Card details go straight to Stripe and never touch the Collective’s servers.</p>
        </div>
      )}
    </AdminDialog>
  );
}

/** The preview's stand-in for Stripe's billing portal: the same choices, applied straight away. */
function DemoPortal({ summary, onClose }: { summary: BillingSummary; onClose: () => void }) {
  const { viewer } = useViewer();
  const act = useAdminMutation((a: DemoPortalAction) => demoPortalAction(viewer, a));
  const sub = summary.subscription!;
  const others = (['storyteller', 'talent', 'filmmaker', 'studio'] as PaidTierId[]).filter((t) => t !== sub.tier);
  return (
    <AdminDialog title="Manage billing" description={PREVIEW_STRIPE_LABEL} onClose={onClose}>
      <div className="mt-6 flex flex-col gap-4 text-sm">
        <p><MockBadge>Demo billing portal</MockBadge></p>
        <p>{tierName(sub.tier)} · {sub.status === 'trialing' ? `trial until ${shortDate(sub.trialEnd)}` : sub.cancelAtPeriodEnd ? `ends ${shortDate(sub.currentPeriodEnd)}` : sub.status === 'past_due' ? `payment failed, access until ${shortDate(sub.graceUntil)}` : `renews ${shortDate(sub.currentPeriodEnd)}`}</p>
        <div className="flex flex-wrap gap-2">
          {others.map((t) => <Button key={t} type="button" variant="secondary" onClick={() => act.run({ switchTo: t })}>Switch to {tierName(t)}</Button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {sub.cancelAtPeriodEnd
            ? <Button type="button" variant="secondary" onClick={() => act.run('resume')}>Keep my membership</Button>
            : <Button type="button" variant="secondary" onClick={() => act.run('cancel')}>Cancel at the end of the period</Button>}
          {sub.status === 'trialing' && <Button type="button" variant="secondary" onClick={() => act.run('end-trial')}>End the trial now (demo)</Button>}
          {sub.status === 'past_due'
            ? <Button type="button" variant="secondary" onClick={() => act.run('pay')}>Update card and pay (demo)</Button>
            : <Button type="button" variant="secondary" onClick={() => act.run('fail-payment')}>Simulate a failed payment (demo)</Button>}
        </div>
        <Errors errors={act.errors} />
        <div><Button type="button" onClick={onClose}>Done</Button></div>
      </div>
    </AdminDialog>
  );
}

function ReferralCard({ summary }: { summary: BillingSummary | null }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const link = useQuery({ queryKey: ['my-referral-link', version], queryFn: () => getMyReferralLink(viewer), enabled: !!summary?.canHaveReferralLink });
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const create = useAdminMutation(() => createReferralLink(viewer), (l) => { setFresh(l.token ? referralUrl(l.token) : null); setCopied(false); });
  const revoke = useAdminMutation(() => revokeReferralLink(viewer), () => setFresh(null));
  if (!summary?.canHaveReferralLink) return null;
  const l = link.data;

  async function copy() {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium">Your referral link</p>
        {summary.isAmbassador && <ButtonLink to="/ambassador" variant="ghost">Ambassador dashboard</ButtonLink>}
      </div>
      <p className="text-xs text-muted">Share it with filmmakers you know. It counts clicks and sign-ups, and when someone you referred first pays, you earn a reward. It never gives anyone Lab access, a tier or a role.</p>
      {fresh && (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-xs text-muted">Copy it now: for your safety the full link is shown only once.</p>
          <div className="flex gap-2"><input readOnly value={fresh} className={inputClass} aria-label="Your referral link" onFocus={(e) => e.currentTarget.select()} /><Button type="button" variant="secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button></div>
        </div>
      )}
      {l && !fresh && <p className="text-sm">Link ending …{l.tokenHint}: {l.clicks} click{l.clicks === 1 ? '' : 's'}, {l.signups} sign-up{l.signups === 1 ? '' : 's'}.</p>}
      <Errors errors={[...create.errors, ...revoke.errors]} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => create.run(undefined)} disabled={create.pending}>{l ? 'Make a new link' : 'Get my referral link'}</Button>
        {l && <Button type="button" variant="ghost" onClick={() => revoke.run(undefined)} disabled={revoke.pending}>Turn off my link</Button>}
      </div>
    </div>
  );
}
