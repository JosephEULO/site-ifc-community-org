import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { STRIPE_LINKS } from '@/core/apiKeys';
import { KeyLinks } from './ApiKeysPanel';
import { useId, useState } from 'react';
import { getSpaces, isDefaultSpace, listAllMembers } from '@/core/api';
import {
  BILLING_IS_DEMO, checkStripeConnection, createDiscountCode, discountWords, getBillingSettings, getStripeStatus, getTierPlans, listAmbassadors,
  listDiscountCodes, money, removeStripeKeys, saveBillingSettings, saveStripeKeys, saveTierPlan, setAmbassador, setDiscountCodeActive, shortDate,
  stripeWebhookUrl, tierName, TRIAL_CHOICES, type BillingSettings, type NewDiscountCode, type StripeKeysInput, type TierPlan, type TrialDays,
} from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

const STRIPE_EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.trial_will_end', 'invoice.paid', 'invoice.payment_failed'];

/** Admin, Billing (Super Admin): connect Stripe, plans and trials, grace and referral settings, discount codes and Ambassadors. */
export function BillingPanel() {
  return (
    <div className="flex flex-col gap-10">
      <StripeConnection />
      <PlansAndTrials />
      <SettingsForm />
      <DiscountCodes />
      <Ambassadors />
    </div>
  );
}

function PanelHeading({ id, title, children, badge }: { id: string; title: string; children?: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="font-display text-3xl">{title}</h2>
        {children && <p className="mt-1 max-w-2xl text-sm text-muted">{children}</p>}
      </div>
      {badge}
    </div>
  );
}

function StripeConnection() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: status } = useQuery({ queryKey: ['stripe-status', version], queryFn: () => getStripeStatus(viewer) });
  const [keys, setKeys] = useState<StripeKeysInput>({ publishableKey: '', secretKey: '', webhookSecret: '' });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const save = useAdminMutation((k: StripeKeysInput) => saveStripeKeys(viewer, k), () => setKeys({ publishableKey: '', secretKey: '', webhookSecret: '' }));
  const check = useAdminMutation(() => checkStripeConnection(viewer));
  const remove = useAdminMutation(() => removeStripeKeys(viewer), () => setConfirmRemove(false));
  const set = (k: keyof StripeKeysInput, v: string) => setKeys((cur) => ({ ...cur, [k]: v }));
  const connected = !!status?.secretKeySaved;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title="Stripe" badge={BILLING_IS_DEMO ? <MockBadge>Preview: keys aren’t kept</MockBadge> : undefined}>
        Connect the Collective’s Stripe account here. The secret key and webhook signing secret are stored encrypted, never shown again (only their last 4 characters), and only the server uses them. Start with test keys; switch to live keys when you’re ready to take payments.
      </PanelHeading>
      <KeyLinks links={STRIPE_LINKS} />
      <Card className="flex flex-col gap-5 p-5">
        {!status ? <Skeleton className="h-16" /> : (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]" data-testid="stripe-status">
            <dt className="text-muted">Status</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {connected ? <Pill tone="tungsten">Connected</Pill> : <Pill>Not connected</Pill>}
              {status.mode && <Pill>{status.mode === 'live' ? 'Live mode: real payments' : 'Test mode: no real charges'}</Pill>}
            </dd>
            <dt className="text-muted">Publishable key</dt><dd className="break-all">{status.publishableKey ?? 'Not saved'}</dd>
            <dt className="text-muted">Secret key</dt><dd>{status.secretKeySaved ? `Saved, ending …${status.secretKeyHint}` : 'Not saved'}</dd>
            <dt className="text-muted">Webhook signing secret</dt><dd>{status.webhookSecretSaved ? `Saved, ending …${status.webhookSecretHint}` : 'Not saved'}</dd>
            {status.checkedAt && <><dt className="text-muted">Last check</dt><dd>{status.checkOk === true ? '✓ ' : status.checkOk === false ? '✕ ' : ''}{status.checkMessage} ({shortDate(status.checkedAt)})</dd></>}
            {status.lastEventAt && <><dt className="text-muted">Last event from Stripe</dt><dd>{shortDate(status.lastEventAt)}</dd></>}
          </dl>
        )}

        <form className="flex flex-col gap-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); save.run(keys); }}>
          <p className="text-sm font-medium">{connected ? 'Replace keys' : 'Paste your keys'}</p>
          <p className="text-xs text-muted">In Stripe: Developers, API keys. Leave a box empty to keep what’s saved.</p>
          <label className={labelClass}>Publishable key (pk_…)
            <input className={inputClass} value={keys.publishableKey} onChange={(e) => set('publishableKey', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label className={labelClass}>Secret key (sk_… or a restricted rk_…)
            <input className={inputClass} type="password" value={keys.secretKey} onChange={(e) => set('secretKey', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label className={labelClass}>Webhook signing secret (whsec_…)
            <input className={inputClass} type="password" value={keys.webhookSecret} onChange={(e) => set('webhookSecret', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <Errors errors={save.errors} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.pending}>Save keys</Button>
            {connected && <Button type="button" variant="secondary" onClick={() => check.run(undefined)} disabled={check.pending}>Check connection</Button>}
            {connected && !confirmRemove && <Button type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>Disconnect Stripe</Button>}
          </div>
          <Errors errors={check.errors} />
          {confirmRemove && (
            <div role="alertdialog" aria-label="Disconnect Stripe?" className="flex flex-col gap-2 border border-danger/60 p-3 text-sm">
              <p>This removes the saved keys. New checkouts and the billing portal stop until keys are saved again. Existing memberships in Stripe aren’t touched.</p>
              <Errors errors={remove.errors} />
              <div className="flex gap-2"><Button type="button" variant="danger" onClick={() => remove.run(undefined)} disabled={remove.pending}>Disconnect</Button><Button type="button" variant="secondary" onClick={() => setConfirmRemove(false)}>Keep it</Button></div>
            </div>
          )}
        </form>

        <div className="flex flex-col gap-2 border-t border-line pt-4 text-sm">
          <p className="font-medium">Webhook</p>
          <p className="text-xs text-muted">In Stripe: Developers, Webhooks, Add endpoint. Use this address, choose these events, then paste the endpoint’s signing secret above.</p>
          <code className="break-all bg-surface-2 px-3 py-2 text-xs">{stripeWebhookUrl()}</code>
          <p className="text-xs text-muted">{STRIPE_EVENTS.join(', ')}</p>
        </div>
      </Card>
    </section>
  );
}

function PlanRow({ plan }: { plan: TierPlan }) {
  const { viewer } = useViewer();
  const [trial, setTrial] = useState<TrialDays>(plan.trialDays);
  const [price, setPrice] = useState(plan.stripePriceId ?? '');
  const save = useAdminMutation(() => saveTierPlan(viewer, plan.tier, trial, price || null));
  const dirty = trial !== plan.trialDays || (price || null) !== plan.stripePriceId;
  return (
    <li className="flex flex-col gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{tierName(plan.tier)}</span>
        <span className="text-sm tabular-nums text-muted">{money(plan.priceCents)}/mo</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
        <label className={labelClass}>Free trial
          <select className={inputClass} value={trial} onChange={(e) => setTrial(Number(e.target.value) as TrialDays)}>
            {TRIAL_CHOICES.map((d) => <option key={d} value={d}>{d === 0 ? 'Off' : `${d} days`}</option>)}
          </select>
        </label>
        <label className={labelClass}>Stripe price ID
          <input className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="price_…" autoComplete="off" spellCheck={false} />
        </label>
        <Button type="button" variant="secondary" onClick={() => save.run(undefined)} disabled={!dirty || save.pending} aria-label={`Save the ${tierName(plan.tier)} plan`}>Save</Button>
      </div>
      <Errors errors={save.errors} />
    </li>
  );
}

function PlansAndTrials() {
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data } = useQuery({ queryKey: ['tier-plans', version], queryFn: getTierPlans });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title="Plans and trials">
        Prices are the ones you approved. For each paid tier, make a monthly price in Stripe (Products) and paste its price ID here. A trial is off, 7, 14 or 30 days; one trial per person, and a discount code skips it. Trial members never get the Lab.
      </PanelHeading>
      <Card className="p-5">
        {!data ? <Skeleton className="h-40" /> : <ul className="flex flex-col gap-4">{data.map((p) => <PlanRow key={`${p.tier}-${p.trialDays}-${p.stripePriceId}`} plan={p} />)}</ul>}
      </Card>
    </section>
  );
}

function SettingsForm() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data } = useQuery({ queryKey: ['billing-settings', version], queryFn: () => getBillingSettings(viewer) });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title="Grace period and referrals">
        When a payment fails, members keep their tier for the grace period while Stripe retries, then move to the free tier (nothing is deleted). Referral settings are placeholders until you decide.
      </PanelHeading>
      <Card className="p-5">{!data ? <Skeleton className="h-32" /> : <SettingsFields key={JSON.stringify(data)} initial={data} viewer={viewer} />}</Card>
    </section>
  );
}

function SettingsFields({ initial, viewer }: { initial: BillingSettings; viewer: ReturnType<typeof useViewer>['viewer'] }) {
  const [s, setS] = useState(initial);
  const save = useAdminMutation(() => saveBillingSettings(viewer, s));
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
      <label className={labelClass}>Grace period (days)
        <input className={inputClass} type="number" min={0} max={30} value={s.graceDays} onChange={(e) => setS({ ...s, graceDays: Number(e.target.value) })} />
      </label>
      <label className={labelClass}>Referral links for
        <select className={inputClass} value={s.referralLinksFor} onChange={(e) => setS({ ...s, referralLinksFor: e.target.value as BillingSettings['referralLinksFor'] })}>
          <option value="ambassadors">Ambassadors only</option>
          <option value="everyone">Every member</option>
        </select>
      </label>
      <label className={labelClass}>Reward
        <select className={inputClass} value={s.referralRewardKind} onChange={(e) => setS({ ...s, referralRewardKind: e.target.value as BillingSettings['referralRewardKind'] })}>
          <option value="credit">Credit on their membership</option>
          <option value="discount">A discount</option>
        </select>
      </label>
      <label className={labelClass}>Reward amount ($)
        <input className={inputClass} type="number" min={0} max={100} step="0.01" value={(s.referralRewardCents / 100).toFixed(2)} onChange={(e) => setS({ ...s, referralRewardCents: Math.round(Number(e.target.value) * 100) })} />
      </label>
      <label className={labelClass}>A referral counts for (days after joining)
        <input className={inputClass} type="number" min={1} max={90} value={s.referralWindowDays} onChange={(e) => setS({ ...s, referralWindowDays: Number(e.target.value) })} />
      </label>
      <div className="flex flex-col justify-end gap-2 sm:col-span-2">
        <Errors errors={save.errors} />
        <div><Button type="submit" disabled={save.pending}>Save settings</Button></div>
      </div>
    </form>
  );
}

function DiscountCodes() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: codes } = useQuery({ queryKey: ['discount-codes', version], queryFn: () => listDiscountCodes(viewer) });
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), placeholderData: keepPreviousData });
  const groups = (spaces ?? []).filter((s) => s.visibility !== 'application' && !isDefaultSpace(s));
  const empty: NewDiscountCode & { kind: 'percent' | 'amount'; value: string } = { code: '', kind: 'percent', value: '', endsAt: '', maxUses: null, spaceIds: [], stripePromotionCodeId: '' };
  const [form, setForm] = useState(empty);
  const create = useAdminMutation((input: NewDiscountCode) => createDiscountCode(viewer, input), () => setForm(empty));
  const toggle = useAdminMutation(({ id, active }: { id: string; active: boolean }) => setDiscountCodeActive(viewer, id, active));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(form.value);
    create.run({
      code: form.code, percentOff: form.kind === 'percent' ? n : null, amountOffCents: form.kind === 'amount' ? Math.round(n * 100) : null,
      endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null, maxUses: form.maxUses || null,
      spaceIds: form.spaceIds, stripePromotionCodeId: form.stripePromotionCodeId || null,
    });
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title="Discount codes">
        Percent or amount off, with an optional end date and use limit. A code can also add the member to chosen Spaces (private ones too) once Stripe confirms the payment. A code can never add anyone to Indie Film Lab. Make the matching promotion code in Stripe (Products, Coupons) and paste its ID.
      </PanelHeading>
      <Card className="flex flex-col gap-5 p-5">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit} aria-label="New discount code">
          <label className={labelClass}>Code
            <input className={inputClass} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="SPRING25" autoComplete="off" />
          </label>
          <div className="grid grid-cols-[8rem_1fr] gap-2">
            <label className={labelClass}>Kind
              <select className={inputClass} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'percent' | 'amount' })}>
                <option value="percent">% off</option>
                <option value="amount">$ off</option>
              </select>
            </label>
            <label className={labelClass}>{form.kind === 'percent' ? 'Percent' : 'Amount ($)'}
              <input className={inputClass} type="number" min={form.kind === 'percent' ? 1 : 0.01} max={form.kind === 'percent' ? 100 : 1000} step={form.kind === 'percent' ? 1 : 0.01} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            </label>
          </div>
          <label className={labelClass}>Ends (optional)
            <input className={inputClass} type="date" value={form.endsAt ?? ''} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
          </label>
          <label className={labelClass}>Use limit (optional)
            <input className={inputClass} type="number" min={1} value={form.maxUses ?? ''} onChange={(e) => setForm({ ...form, maxUses: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <label className={labelClass}>Stripe promotion code ID
            <input className={inputClass} value={form.stripePromotionCodeId ?? ''} onChange={(e) => setForm({ ...form, stripePromotionCodeId: e.target.value })} placeholder="promo_…" autoComplete="off" spellCheck={false} />
          </label>
          <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Also add to these Spaces (optional)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {groups.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.spaceIds?.includes(s.id) ?? false}
                    onChange={(e) => setForm({ ...form, spaceIds: e.target.checked ? [...(form.spaceIds ?? []), s.id] : (form.spaceIds ?? []).filter((x) => x !== s.id) })} />
                  {s.name}{s.visibility === 'private' ? ' (private)' : ''}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Errors errors={create.errors} />
            <div><Button type="submit" disabled={create.pending || !form.code || !form.value}>Make code</Button></div>
          </div>
        </form>
        <Errors errors={toggle.errors} />
        {!codes ? <Skeleton className="h-16" /> : codes.length === 0 ? <p className="text-sm text-muted">No codes yet.</p> : (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium tracking-wide">{c.code} {!c.active && <Pill>Off</Pill>}</p>
                  <p className="text-xs text-muted">
                    {discountWords(c)} · used {c.useCount}{c.maxUses != null ? ` of ${c.maxUses}` : ''}{c.endsAt ? ` · ends ${shortDate(c.endsAt)}` : ''}
                    {c.spaceIds.length ? ` · adds to ${c.spaceIds.map((id) => groups.find((s) => s.id === id)?.name ?? 'a Space').join(', ')}` : ''}
                    {c.stripePromotionCodeId ? '' : ' · not set up in Stripe yet'}
                  </p>
                </div>
                <Button type="button" variant="ghost" onClick={() => toggle.run({ id: c.id, active: !c.active })} aria-label={`${c.active ? 'Turn off' : 'Turn on'} ${c.code}`}>{c.active ? 'Turn off' : 'Turn on'}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function Ambassadors() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: rows } = useQuery({ queryKey: ['ambassadors', version], queryFn: () => listAmbassadors(viewer) });
  const { data: members } = useQuery({ queryKey: ['members-all', account.id, version], queryFn: () => listAllMembers(viewer), placeholderData: keepPreviousData });
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), placeholderData: keepPreviousData });
  const groups = (spaces ?? []).filter((s) => s.visibility !== 'application' && !isDefaultSpace(s));
  const [memberId, setMemberId] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const add = useAdminMutation(() => setAmbassador(viewer, memberId, true, spaceId || null), () => { setMemberId(''); setSpaceId(''); });
  const removeOne = useAdminMutation((id: string) => setAmbassador(viewer, id, false));
  const candidates = (members ?? []).filter((m) => !rows?.some((r) => r.memberId === m.id));

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title="Ambassadors">
        Members you invite into the referral program. Each gets an Ambassador badge, a referral link and a small dashboard, and can host one group Space as its moderator, nothing more. Being an Ambassador never gives Lab access, a tier or a role.
      </PanelHeading>
      <Card className="flex flex-col gap-4 p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); add.run(undefined); }} aria-label="Add an Ambassador">
          <label className={labelClass}>Member
            <select className={inputClass} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">Choose a member</option>
              {candidates.map((m) => <option key={m.id} value={m.id}>{m.displayName} (@{m.handle})</option>)}
            </select>
          </label>
          <label className={labelClass}>Hosts (optional)
            <select className={inputClass} value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
              <option value="">No Space</option>
              {groups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <Button type="submit" disabled={!memberId || add.pending}>Add</Button>
        </form>
        <Errors errors={[...add.errors, ...removeOne.errors]} />
        {!rows ? <Skeleton className="h-12" /> : rows.length === 0 ? <p className="text-sm text-muted">No Ambassadors yet.</p> : (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {rows.map((r) => (
              <li key={r.memberId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>{r.name} <span className="text-muted">@{r.handle}</span>{r.spaceId ? <span className="text-muted"> · hosts {groups.find((s) => s.id === r.spaceId)?.name ?? 'a Space'}</span> : null}</span>
                <Button type="button" variant="ghost" onClick={() => removeOne.run(r.memberId)} aria-label={`Remove ${r.name} from the Ambassador program`}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
