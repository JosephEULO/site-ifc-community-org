import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import {
  BILLING_IS_DEMO, completeDemoCheckout, createReferralLink, demoPortalAction, getBillingSummary, getCheckoutPlan, getMyReferralLink, getTierPlans,
  openBillingPortal, planOf, referralUrl, revokeReferralLink, shortReferralUrl, startCheckout, tierName,
  type BillingSummary, type CheckoutPlan, type DemoPortalAction, type PlanId, type ReferralLink, type TierPlan,
} from '@/core/billing';
import { isModuleOn } from '@/core/api';
import { NOT_AVAILABLE_PLANS, TALENT_CREATOR_PLAN, TIERS, perMonth, talentCreatorPrice, talentCreatorUnlocks, tierRank } from '@/core/membership/tiers';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, MockBadge, Pill } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { Section } from '@/features/settings/SettingsParts';
import { fmtNumber, useT } from '@/core/i18n';
import { cents, longDate, standingWords, trialLabel } from './billingWords';
import { shortReferralLinksOn } from './InviteFriendsButton';

/**
 * The paths a member sees under "Choose a path" (PLUS-002, owner, Dec 22, 2026): every plan, cheapest first, except
 * Collective+ Talent & Creator while collective_plus is off (then Creator already includes Talent). Studio is shown but
 * can't be chosen yet (NOT_AVAILABLE_PLANS).
 */
export function shownPaths(plans: TierPlan[], plusOn: boolean): TierPlan[] {
  return plans.filter((p) => p.tier !== TALENT_CREATOR_PLAN || plusOn);
}

/** Settings, Membership: your tier, choosing a path (with a trial or a code), Manage billing, and your referral link. */
export function MembershipSection({ memberId }: { memberId: string }) {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const summary = useQuery({ queryKey: ['billing-summary', memberId, version], queryFn: () => getBillingSummary(viewer) });
  const plans = useQuery({ queryKey: ['tier-plans', version], queryFn: getTierPlans });
  const [choosing, setChoosing] = useState<TierPlan | null>(null);
  const [portal, setPortal] = useState(false);
  const portalOpen = useAdminMutation(() => openBillingPortal(viewer), (r) => (r.kind === 'redirect' ? window.location.assign(r.url) : setPortal(true)));

  const s = summary.data;
  const plusOn = isModuleOn('collective_plus');
  const tier = TIERS.find((x) => x.id === (s?.tier ?? 'community'))!;
  const paidPath = s?.source === 'stripe' && s.subscription ? planOf(s.subscription) : null;
  const included = TIERS.slice(0, tierRank(tier.id) + 1).flatMap((x) => x.unlocks).concat(paidPath === TALENT_CREATOR_PLAN ? talentCreatorUnlocks() : []);
  // Someone who pays sees the price their own subscription was sold at, whatever the level costs a new sign-up now (MOD-001).
  const ownPrice = s?.source === 'stripe' ? s.subscription?.priceCents ?? null : null;
  const paying = !!s?.subscription && s.source === 'stripe';
  const badge = BILLING_IS_DEMO ? <MockBadge>{t('MembershipSection.demoBadge')}</MockBadge> : undefined;

  return (
    <Section anchor="membership" title={t('MembershipSection.title')} description={t('MembershipSection.description')} badge={badge}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display text-3xl text-tungsten">{paidPath === TALENT_CREATOR_PLAN ? tierName(paidPath) : tier.name}</p>
        <p className="text-sm text-muted">{ownPrice !== null ? perMonth(ownPrice) : paidPath === TALENT_CREATOR_PLAN ? talentCreatorPrice() : tier.price}</p>
      </div>
      {s && <p className="text-sm" data-testid="membership-standing">{standingWords(s)}</p>}
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2" aria-label={t('MembershipSection.included')}>
        {included.map((item) => <li key={item} className="flex items-center gap-2"><span aria-hidden className="size-1.5 rounded-full bg-tungsten" />{item}</li>)}
      </ul>

      {paying ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button type="button" variant="secondary" onClick={() => portalOpen.run(undefined)} disabled={portalOpen.pending}>{t('MembershipSection.manage')}</Button>
          <p className="min-w-0 break-words text-xs text-muted">{t('MembershipSection.manageHint')}</p>
          <Errors errors={portalOpen.errors} />
        </div>
      ) : (
        plans.data && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-sm font-medium">{t('MembershipSection.choosePlan')}</p>
            <ul className="grid gap-3 sm:grid-cols-2">
              {shownPaths(plans.data, plusOn).map((p) => {
                const current = s?.tier === p.tier;
                if (NOT_AVAILABLE_PLANS.includes(p.tier)) {
                  return (
                    <li key={p.tier} className={clsx('flex flex-col gap-2 border p-4', current ? 'border-tungsten bg-tungsten-soft' : 'border-dashed border-line')} data-testid={`path-${p.tier}-soon`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">{tierName(p.tier)}</span>
                        <span className="text-sm tabular-nums text-muted">{t('MembershipSection.perMonth', { amount: cents(p.priceCents) })}</span>
                      </div>
                      <Pill className="self-start">{t('MembershipSection.comingSoon')}</Pill>
                      <p className="text-xs text-muted">{current ? t('MembershipSection.youKeepIt', { tier: tierName(p.tier) }) : t('MembershipSection.notAvailable')}</p>
                    </li>
                  );
                }
                return (
                  <li key={p.tier} className={clsx('flex flex-col gap-2 border p-4', current ? 'border-tungsten bg-tungsten-soft' : 'border-line')}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{tierName(p.tier)}</span>
                      <span className="text-sm tabular-nums text-muted">{t('MembershipSection.perMonth', { amount: cents(p.priceCents) })}</span>
                    </div>
                    {p.trialDays > 0 && s?.trialAvailable && <Pill tone="tungsten">{trialLabel(p.trialDays)}</Pill>}
                    <Button type="button" variant={current ? 'secondary' : 'primary'} onClick={() => setChoosing(p)} aria-label={t('MembershipSection.chooseTier', { tier: tierName(p.tier) })}>
                      {current ? t('MembershipSection.payForTier') : t('MembershipSection.choose')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      )}

      <ReferralCard summary={s ?? null} />
      <p className="text-xs text-muted">{t('MembershipSection.labNote')}</p>
      {choosing && <CheckoutDialog plan={choosing} onClose={() => setChoosing(null)} />}
      {portal && s && <DemoPortal summary={s} onClose={() => setPortal(false)} />}
    </Section>
  );
}

function CheckoutDialog({ plan, onClose }: { plan: TierPlan; onClose: () => void }) {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<CheckoutPlan | null>(null);
  const [checkErrors, setCheckErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<CheckoutPlan | null>(null);
  const start = useAdminMutation(() => startCheckout(viewer, plan.tier, code || null, plan.priceCents), (r) => (r.kind === 'redirect' ? window.location.assign(r.url) : setDemo(r.plan)));
  const pay = useAdminMutation(() => completeDemoCheckout(viewer, plan.tier, code || null, demo?.priceCents), () => onClose());
  const shown = preview ?? null;

  async function checkCode() {
    const r = await getCheckoutPlan(viewer, plan.tier, code || null);
    if (r.ok) { setPreview(r.value); setCheckErrors([]); } else { setPreview(null); setCheckErrors(r.errors); }
  }

  return (
    <AdminDialog title={t('CheckoutDialog.title', { tier: tierName(plan.tier) })} description={t('CheckoutDialog.description', { amount: cents(plan.priceCents) })} onClose={onClose}>
      {demo ? (
        <div className="mt-6 flex flex-col gap-4">
          <p className="text-sm"><MockBadge>{t('CheckoutDialog.demoBadge')}</MockBadge></p>
          <p className="text-sm">{t('Words.previewStripe')}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">{t('CheckoutDialog.plan')}</dt><dd>{t('CheckoutDialog.planLine', { tier: tierName(demo.tier), amount: cents(demo.priceCents) })}</dd>
            <dt className="text-muted">{t('CheckoutDialog.trial')}</dt><dd>{demo.trialDays > 0 ? t('CheckoutDialog.trialDays', { count: demo.trialDays }) : t('CheckoutDialog.noTrial')}</dd>
            {demo.code?.valid && <><dt className="text-muted">{t('CheckoutDialog.code')}</dt><dd>{demo.code.code}</dd></>}
          </dl>
          <Errors errors={pay.errors} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => pay.run(undefined)} disabled={pay.pending}>{demo.trialDays > 0 ? t('CheckoutDialog.startTrial') : t('CheckoutDialog.pay')}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>{t('common:cancel')}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-4">
          {plan.trialDays > 0 && <p className="text-sm">{t('CheckoutDialog.trialNote', { trial: trialLabel(plan.trialDays), amount: cents(plan.priceCents) })}</p>}
          <div className="flex flex-col gap-2">
            <label className={labelClass}>{t('CheckoutDialog.discountCode')}
              <span className="flex flex-wrap gap-2">
                <input className={inputClass} value={code} onChange={(e) => { setCode(e.target.value); setPreview(null); }} autoComplete="off" />
                <Button type="button" variant="secondary" onClick={checkCode} disabled={!code.trim()}>{t('CheckoutDialog.check')}</Button>
              </span>
            </label>
            <Errors errors={checkErrors} />
            {shown?.code?.valid && (
              <p className="text-sm text-tungsten" role="status">
                {shown.code.percentOff != null ? t('CheckoutDialog.percentOff', { percent: fmtNumber(shown.code.percentOff) }) : t('CheckoutDialog.amountOff', { amount: cents(shown.code.amountOffCents ?? 0) })}
                {shown.code.addsToSpaces > 0 ? t('CheckoutDialog.addsToSpaces', { count: shown.code.addsToSpaces }) : ''}{t('CheckoutDialog.skipsTrial')}
              </p>
            )}
          </div>
          <Errors errors={start.errors} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => start.run(undefined)} disabled={start.pending}>{t('CheckoutDialog.continue')}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>{t('CheckoutDialog.notNow')}</Button>
          </div>
          <p className="text-xs text-muted">{t('CheckoutDialog.cardNote')}</p>
        </div>
      )}
    </AdminDialog>
  );
}

/** The preview's stand-in for Stripe's billing portal: the same choices, applied straight away. */
function DemoPortal({ summary, onClose }: { summary: BillingSummary; onClose: () => void }) {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const act = useAdminMutation((a: DemoPortalAction) => demoPortalAction(viewer, a));
  const sub = summary.subscription!;
  // The same paths as checkout: never Studio (not available yet); Talent & Creator only while Collective+ levels is on.
  const others = (['storyteller', 'talent', 'filmmaker', ...(isModuleOn('collective_plus') ? [TALENT_CREATOR_PLAN] : [])] as PlanId[]).filter((x) => x !== planOf(sub));
  return (
    <AdminDialog title={t('MembershipSection.manage')} description={t('Words.previewStripe')} onClose={onClose}>
      <div className="mt-6 flex flex-col gap-4 text-sm">
        <p><MockBadge>{t('DemoPortal.badge')}</MockBadge></p>
        <p>{tierName(planOf(sub))} · {sub.status === 'trialing' ? t('DemoPortal.trialUntil', { date: longDate(sub.trialEnd) }) : sub.cancelAtPeriodEnd ? t('DemoPortal.ends', { date: longDate(sub.currentPeriodEnd) }) : sub.status === 'past_due' ? t('DemoPortal.failed', { date: longDate(sub.graceUntil) }) : t('DemoPortal.renews', { date: longDate(sub.currentPeriodEnd) })}</p>
        <div className="flex flex-wrap gap-2">
          {others.map((x) => <Button key={x} type="button" variant="secondary" onClick={() => act.run({ switchTo: x })}>{t('DemoPortal.switchTo', { tier: tierName(x) })}</Button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {sub.cancelAtPeriodEnd
            ? <Button type="button" variant="secondary" onClick={() => act.run('resume')}>{t('DemoPortal.keep')}</Button>
            : <Button type="button" variant="secondary" onClick={() => act.run('cancel')}>{t('DemoPortal.cancel')}</Button>}
          {sub.status === 'trialing' && <Button type="button" variant="secondary" onClick={() => act.run('end-trial')}>{t('DemoPortal.endTrial')}</Button>}
          {sub.status === 'past_due'
            ? <Button type="button" variant="secondary" onClick={() => act.run('pay')}>{t('DemoPortal.updateCard')}</Button>
            : <Button type="button" variant="secondary" onClick={() => act.run('fail-payment')}>{t('DemoPortal.simulateFail')}</Button>}
        </div>
        <Errors errors={act.errors} />
        <div><Button type="button" onClick={onClose}>{t('common:done')}</Button></div>
      </div>
    </AdminDialog>
  );
}

function ReferralCard({ summary }: { summary: BillingSummary | null }) {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const link = useQuery({ queryKey: ['my-referral-link', version], queryFn: () => getMyReferralLink(viewer), enabled: !!summary?.canHaveReferralLink });
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const create = useAdminMutation(() => createReferralLink(viewer), (l) => { setFresh(l.token ? referralUrl(l.token) : null); setCopied(false); });
  const revoke = useAdminMutation(() => revokeReferralLink(viewer), () => setFresh(null));
  if (!summary?.canHaveReferralLink) return null;
  const l = link.data;
  if (shortReferralLinksOn()) return <ShortReferralCard summary={summary} link={l ?? null} create={create} revoke={revoke} />;

  async function copy() {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{t('ReferralCard.heading')}</p>
        {summary.isAmbassador && <ButtonLink to="/ambassador" variant="ghost">{t('ReferralCard.dashboard')}</ButtonLink>}
      </div>
      <p className="text-xs text-muted">{t('ReferralCard.intro')}</p>
      {fresh && (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-xs text-muted">{t('ReferralCard.copyNow')}</p>
          <div className="flex gap-2"><input readOnly value={fresh} className={inputClass} aria-label={t('ReferralCard.heading')} onFocus={(e) => e.currentTarget.select()} /><Button type="button" variant="secondary" onClick={copy}>{copied ? t('common:copied') : t('common:copy')}</Button></div>
        </div>
      )}
      {l && !fresh && <p className="text-sm">{t('ReferralCard.linkStats', { hint: l.tokenHint, clicks: t('ReferralCard.clicks', { count: l.clicks }), signups: t('ReferralCard.signups', { count: l.signups }) })}</p>}
      <Errors errors={[...create.errors, ...revoke.errors]} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => create.run(undefined)} disabled={create.pending}>{l ? t('ReferralCard.newLink') : t('ReferralCard.getLink')}</Button>
        {l && <Button type="button" variant="ghost" onClick={() => revoke.run(undefined)} disabled={revoke.pending}>{t('ReferralCard.turnOff')}</Button>}
      </div>
    </div>
  );
}

/** The referral card with short links (short_referral_links): the whole link always shows, ready to copy. A member whose
 * link has no short code yet gets one with "Get my short link"; the link, its counts and its old long address stay. */
function ShortReferralCard({ summary, link: l, create, revoke }: {
  summary: BillingSummary;
  link: ReferralLink | null;
  create: { run: (a: undefined) => void; pending: boolean; errors: string[] };
  revoke: { run: (a: undefined) => void; pending: boolean; errors: string[] };
}) {
  const { t } = useT('billing');
  const [copied, setCopied] = useState(false);
  const url = l?.shortCode ? shortReferralUrl(l.shortCode) : null;

  async function copy() {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4" data-testid="short-referral-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{t('ReferralCard.heading')}</p>
        {summary.isAmbassador && <ButtonLink to="/ambassador" variant="ghost">{t('ReferralCard.dashboard')}</ButtonLink>}
      </div>
      <p className="text-xs text-muted">{t('ReferralCard.shortIntro')}</p>
      {url && (
        <div className="flex flex-wrap gap-2">
          <input readOnly value={url} className={clsx(inputClass, 'min-w-0 flex-1')} aria-label={t('ReferralCard.heading')} onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" variant="secondary" onClick={() => void copy()}>{copied ? t('common:copied') : t('ReferralCard.copyLink')}</Button>
        </div>
      )}
      {l && <p className="text-sm">{t('ReferralCard.shortStats', { clicks: t('ReferralCard.clicks', { count: l.clicks }), signups: t('ReferralCard.signups', { count: l.signups }) })}</p>}
      <Errors errors={[...create.errors, ...revoke.errors]} />
      <div className="flex flex-wrap gap-2">
        {!l && <Button type="button" variant="secondary" onClick={() => create.run(undefined)} disabled={create.pending}>{t('ReferralCard.getLink')}</Button>}
        {l && !l.shortCode && <Button type="button" variant="secondary" onClick={() => create.run(undefined)} disabled={create.pending}>{t('ReferralCard.getShortLink')}</Button>}
        {l && <Button type="button" variant="ghost" onClick={() => revoke.run(undefined)} disabled={revoke.pending}>{t('ReferralCard.turnOff')}</Button>}
      </div>
    </div>
  );
}
