import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { STRIPE_LINKS } from '@/core/apiKeys';
import { KeyLinks } from './ApiKeysPanel';
import { useId, useState } from 'react';
import { getSpaces, isDefaultSpace, listAllMembers } from '@/core/api';
import {
  BILLING_IS_DEMO, checkStripeConnection, createDiscountCode, discountWords, getBillingSettings, getInviteCounts, getStripeStatus, getTierPlans, listAmbassadors,
  listDiscountCodes, removeStripeKeys, saveBillingSettings, saveStripeKeys, saveTierPlan, setAmbassador, setDiscountCodeActive,
  stripeWebhookUrls, TRIAL_CHOICES, type BillingSettings, type NewDiscountCode, type StripeKeysInput, type TierPlan, type TrialDays,
} from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { longDate, tierLabel } from './adminFormat';
import { fmtMoney, fmtNumber, useT } from '@/core/i18n';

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
      <InviteCounts />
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
  const hooks = stripeWebhookUrls();
  const { t } = useT('admin');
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
      <PanelHeading id={headingId} title="Stripe" badge={BILLING_IS_DEMO ? <MockBadge>{t('keysNotKept')}</MockBadge> : undefined}>
        {t('StripeConnection.intro')}
      </PanelHeading>
      <KeyLinks links={STRIPE_LINKS} keyPrefix="apiKeys.stripeLinks" />
      <Card className="flex flex-col gap-5 p-5">
        {!status ? <Skeleton className="h-16" /> : (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]" data-testid="stripe-status">
            <dt className="text-muted">{t('StripeConnection.status')}</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {connected ? <Pill tone="tungsten">{t('StripeConnection.connected')}</Pill> : <Pill>{t('StripeConnection.notConnected')}</Pill>}
              {status.mode && <Pill>{status.mode === 'live' ? t('StripeConnection.liveMode') : t('StripeConnection.testMode')}</Pill>}
            </dd>
            <dt className="text-muted">{t('StripeConnection.publishable')}</dt><dd className="break-all">{status.publishableKey ?? t('StripeConnection.notSaved')}</dd>
            <dt className="text-muted">{t('StripeConnection.secret')}</dt><dd>{status.secretKeySaved ? t('StripeConnection.savedEnding', { hint: status.secretKeyHint }) : t('StripeConnection.notSaved')}</dd>
            <dt className="text-muted">{t('StripeConnection.webhookSecret')}</dt><dd>{status.webhookSecretSaved ? t('StripeConnection.savedEnding', { hint: status.webhookSecretHint }) : t('StripeConnection.notSaved')}</dd>
            {status.checkedAt && <><dt className="text-muted">{t('StripeConnection.lastCheck')}</dt><dd>{status.checkOk === true ? '✓ ' : status.checkOk === false ? '✕ ' : ''}{status.checkMessage} ({longDate(status.checkedAt)})</dd></>}
            {status.lastEventAt && <><dt className="text-muted">{t('StripeConnection.lastEvent')}</dt><dd>{longDate(status.lastEventAt)}</dd></>}
          </dl>
        )}

        <form className="flex flex-col gap-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); save.run(keys); }}>
          <p className="text-sm font-medium">{connected ? t('StripeConnection.replaceKeys') : t('StripeConnection.pasteKeys')}</p>
          <p className="text-xs text-muted">{t('StripeConnection.where')}</p>
          <label className={labelClass}>{t('StripeConnection.publishableField')}
            <input className={inputClass} value={keys.publishableKey} onChange={(e) => set('publishableKey', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label className={labelClass}>{t('StripeConnection.secretField')}
            <input className={inputClass} type="password" value={keys.secretKey} onChange={(e) => set('secretKey', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label className={labelClass}>{t('StripeConnection.webhookField')}
            <input className={inputClass} type="password" value={keys.webhookSecret} onChange={(e) => set('webhookSecret', e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <Errors errors={save.errors} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.pending}>{t('StripeConnection.saveKeys')}</Button>
            {connected && <Button type="button" variant="secondary" onClick={() => check.run(undefined)} disabled={check.pending}>{t('ServiceCard.check')}</Button>}
            {connected && !confirmRemove && <Button type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>{t('StripeConnection.disconnectStripe')}</Button>}
          </div>
          <Errors errors={check.errors} />
          {confirmRemove && (
            <div role="alertdialog" aria-label={t('StripeConnection.disconnectAsk')} className="flex flex-col gap-2 border border-danger/60 p-3 text-sm">
              <p>{t('StripeConnection.disconnectBody')}</p>
              <Errors errors={remove.errors} />
              <div className="flex flex-wrap gap-2"><Button type="button" variant="danger" onClick={() => remove.run(undefined)} disabled={remove.pending}>{t('StripeConnection.disconnect')}</Button><Button type="button" variant="secondary" onClick={() => setConfirmRemove(false)}>{t('keepIt')}</Button></div>
            </div>
          )}
        </form>

        <div className="flex flex-col gap-2 border-t border-line pt-4 text-sm">
          <p className="font-medium">{t('StripeConnection.webhook')}</p>
          <p className="text-xs text-muted">{t('StripeConnection.webhookHow')}</p>
          <code className="break-all bg-surface-2 px-3 py-2 text-xs">{hooks.active}</code>
          {hooks.fallback && (
            <>
              <p className="text-xs text-muted">{t(hooks.onCloudflare ? 'StripeConnection.webhookFallbackSupabase' : 'StripeConnection.webhookFallbackCloudflare')}</p>
              <code className="break-all bg-surface-2 px-3 py-2 text-xs text-muted">{hooks.fallback}</code>
            </>
          )}
          <p className="text-xs text-muted">{STRIPE_EVENTS.join(', ')}</p>
        </div>
      </Card>
    </section>
  );
}

function PlanRow({ plan }: { plan: TierPlan }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [trial, setTrial] = useState<TrialDays>(plan.trialDays);
  const [price, setPrice] = useState(plan.stripePriceId ?? '');
  const save = useAdminMutation(() => saveTierPlan(viewer, plan.tier, trial, price || null));
  const dirty = trial !== plan.trialDays || (price || null) !== plan.stripePriceId;
  return (
    <li className="flex flex-col gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{tierLabel(plan.tier)}</span>
        <span className="text-sm tabular-nums text-muted">{t('PlanRow.perMonth', { price: fmtMoney(plan.priceCents / 100) })}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
        <label className={labelClass}>{t('PlanRow.trial')}
          <select className={inputClass} value={trial} onChange={(e) => setTrial(Number(e.target.value) as TrialDays)}>
            {TRIAL_CHOICES.map((d) => <option key={d} value={d}>{d === 0 ? t('PlanRow.off') : t('PlanRow.days', { count: d })}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('PlanRow.priceId')}{/* i18n-ignore: the placeholder below is a Stripe ID shape */}
          <input className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="price_…" autoComplete="off" spellCheck={false} />
        </label>
        <Button type="button" variant="secondary" onClick={() => save.run(undefined)} disabled={!dirty || save.pending} aria-label={t('PlanRow.saveLabel', { tier: tierLabel(plan.tier) })}>{t('common:save')}</Button>
      </div>
      <Errors errors={save.errors} />
    </li>
  );
}

function PlansAndTrials() {
  const { t } = useT('admin');
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data } = useQuery({ queryKey: ['tier-plans', version], queryFn: getTierPlans });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title={t('PlansAndTrials.title')}>
        {t('PlansAndTrials.intro')}
      </PanelHeading>
      <Card className="p-5">
        {!data ? <Skeleton className="h-40" /> : <ul className="flex flex-col gap-4">{data.map((p) => <PlanRow key={`${p.tier}-${p.trialDays}-${p.stripePriceId}`} plan={p} />)}</ul>}
      </Card>
    </section>
  );
}

function SettingsForm() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data } = useQuery({ queryKey: ['billing-settings', version], queryFn: () => getBillingSettings(viewer) });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title={t('BillingSettings.title')}>
        {t('BillingSettings.intro')}
      </PanelHeading>
      <Card className="p-5">{!data ? <Skeleton className="h-32" /> : <SettingsFields key={JSON.stringify(data)} initial={data} viewer={viewer} />}</Card>
    </section>
  );
}

function SettingsFields({ initial, viewer }: { initial: BillingSettings; viewer: ReturnType<typeof useViewer>['viewer'] }) {
  const { t } = useT('admin');
  const [s, setS] = useState(initial);
  const save = useAdminMutation(() => saveBillingSettings(viewer, s));
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
      <label className={labelClass}>{t('BillingSettings.grace')}
        <input className={inputClass} type="number" min={0} max={30} value={s.graceDays} onChange={(e) => setS({ ...s, graceDays: Number(e.target.value) })} />
      </label>
      <label className={labelClass}>{t('BillingSettings.linksFor')}
        <select className={inputClass} value={s.referralLinksFor} onChange={(e) => setS({ ...s, referralLinksFor: e.target.value as BillingSettings['referralLinksFor'] })}>
          <option value="ambassadors">{t('BillingSettings.ambassadorsOnly')}</option>
          <option value="everyone">{t('BillingSettings.everyMember')}</option>
        </select>
      </label>
      <label className={labelClass}>{t('BillingSettings.reward')}
        <select className={inputClass} value={s.referralRewardKind} onChange={(e) => setS({ ...s, referralRewardKind: e.target.value as BillingSettings['referralRewardKind'] })}>
          <option value="credit">{t('BillingSettings.credit')}</option>
          <option value="discount">{t('BillingSettings.discount')}</option>
        </select>
      </label>
      <label className={labelClass}>{t('BillingSettings.amount')}
        <input className={inputClass} type="number" min={0} max={100} step="0.01" value={(s.referralRewardCents / 100).toFixed(2)} onChange={(e) => setS({ ...s, referralRewardCents: Math.round(Number(e.target.value) * 100) })} />
      </label>
      <label className={labelClass}>{t('BillingSettings.window')}
        <input className={inputClass} type="number" min={1} max={90} value={s.referralWindowDays} onChange={(e) => setS({ ...s, referralWindowDays: Number(e.target.value) })} />
      </label>
      <div className="flex flex-col justify-end gap-2 sm:col-span-2">
        <Errors errors={save.errors} />
        <div><Button type="submit" disabled={save.pending}>{t('BillingSettings.save')}</Button></div>
      </div>
    </form>
  );
}

function DiscountCodes() {
  const { t } = useT('admin');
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
      <PanelHeading id={headingId} title={t('DiscountCodes.title')}>
        {t('DiscountCodes.intro')}
      </PanelHeading>
      <Card className="flex flex-col gap-5 p-5">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit} aria-label={t('DiscountCodes.new')}>
          <label className={labelClass}>{t('DiscountCodes.code')}{/* i18n-ignore: the placeholder below is a sample code, not wording */}
            <input className={inputClass} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="SPRING25" autoComplete="off" />
          </label>
          <div className="grid grid-cols-[8rem_1fr] gap-2">
            <label className={labelClass}>{t('DiscountCodes.kind')}
              <select className={inputClass} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'percent' | 'amount' })}>
                <option value="percent">{t('DiscountCodes.percentOff')}</option>
                <option value="amount">{t('DiscountCodes.amountOff')}</option>
              </select>
            </label>
            <label className={labelClass}>{form.kind === 'percent' ? t('DiscountCodes.percent') : t('DiscountCodes.amount')}
              <input className={inputClass} type="number" min={form.kind === 'percent' ? 1 : 0.01} max={form.kind === 'percent' ? 100 : 1000} step={form.kind === 'percent' ? 1 : 0.01} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            </label>
          </div>
          <label className={labelClass}>{t('HandTierDialog.ends')}
            <input className={inputClass} type="date" value={form.endsAt ?? ''} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
          </label>
          <label className={labelClass}>{t('DiscountCodes.useLimit')}
            <input className={inputClass} type="number" min={1} value={form.maxUses ?? ''} onChange={(e) => setForm({ ...form, maxUses: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <label className={labelClass}>{t('DiscountCodes.promoId')}{/* i18n-ignore: the placeholder below is a Stripe ID shape */}
            <input className={inputClass} value={form.stripePromotionCodeId ?? ''} onChange={(e) => setForm({ ...form, stripePromotionCodeId: e.target.value })} placeholder="promo_…" autoComplete="off" spellCheck={false} />
          </label>
          <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('DiscountCodes.alsoAdd')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {groups.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.spaceIds?.includes(s.id) ?? false}
                    onChange={(e) => setForm({ ...form, spaceIds: e.target.checked ? [...(form.spaceIds ?? []), s.id] : (form.spaceIds ?? []).filter((x) => x !== s.id) })} />
                  {s.name}{s.visibility === 'private' ? ` ${t('private')}` : ''}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Errors errors={create.errors} />
            <div><Button type="submit" disabled={create.pending || !form.code || !form.value}>{t('DiscountCodes.make')}</Button></div>
          </div>
        </form>
        <Errors errors={toggle.errors} />
        {!codes ? <Skeleton className="h-16" /> : codes.length === 0 ? <p className="text-sm text-muted">{t('DiscountCodes.none')}</p> : (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium tracking-wide">{c.code} {!c.active && <Pill>{t('PlanRow.off')}</Pill>}</p>
                  <p className="text-xs text-muted">
                    {discountWords(c)} · {c.maxUses != null ? t('DiscountCodes.usedOf', { used: fmtNumber(c.useCount), max: fmtNumber(c.maxUses) }) : t('DiscountCodes.used', { used: fmtNumber(c.useCount) })}{c.endsAt ? ` · ${t('DiscountCodes.ends', { date: longDate(c.endsAt) })}` : ''}
                    {c.spaceIds.length ? ` · ${t('DiscountCodes.addsTo', { spaces: c.spaceIds.map((id) => groups.find((s) => s.id === id)?.name ?? t('aSpace')).join(', ') })}` : ''}
                    {c.stripePromotionCodeId ? '' : ` · ${t('DiscountCodes.notInStripe')}`}
                  </p>
                </div>
                <Button type="button" variant="ghost" onClick={() => toggle.run({ id: c.id, active: !c.active })} aria-label={c.active ? t('DiscountCodes.turnOffLabel', { code: c.code }) : t('DiscountCodes.turnOnLabel', { code: c.code })}>{c.active ? t('DiscountCodes.turnOff') : t('DiscountCodes.turnOn')}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function Ambassadors() {
  const { t } = useT('admin');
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
      <PanelHeading id={headingId} title={t('Ambassadors.title')}>
        {t('Ambassadors.intro')}
      </PanelHeading>
      <Card className="flex flex-col gap-4 p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); add.run(undefined); }} aria-label={t('Ambassadors.add')}>
          <label className={labelClass}>{t('NoteForm.member')}
            <select className={inputClass} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">{t('chooseMember')}</option>
              {candidates.map((m) => <option key={m.id} value={m.id}>{m.displayName} (@{m.handle})</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Ambassadors.hosts')}
            <select className={inputClass} value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
              <option value="">{t('Ambassadors.noSpace')}</option>
              {groups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <Button type="submit" disabled={!memberId || add.pending}>{t('common:add')}</Button>
        </form>
        <Errors errors={[...add.errors, ...removeOne.errors]} />
        {!rows ? <Skeleton className="h-12" /> : rows.length === 0 ? <p className="text-sm text-muted">{t('Ambassadors.none')}</p> : (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {rows.map((r) => (
              <li key={r.memberId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>{r.name} <span dir="ltr" className="text-muted">@{r.handle}</span>{r.spaceId ? <span className="text-muted"> · {t('Ambassadors.hostsSpace', { space: groups.find((s) => s.id === r.spaceId)?.name ?? t('aSpace') })}</span> : null}</span>
                <Button type="button" variant="ghost" onClick={() => removeOne.run(r.memberId)} aria-label={t('Ambassadors.removeLabel', { name: r.name })}>{t('common:remove')}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

/** Each inviter's two counts (invite_request_credit): Invited and Became members. Shown only while that switch is on. */
export function InviteCounts() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: rows, isLoading } = useQuery({ queryKey: ['invite-counts', version], queryFn: () => getInviteCounts(viewer) });
  if (isLoading || !rows) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PanelHeading id={headingId} title={t('InviteCounts.title')}>
        {t('InviteCounts.intro')}
      </PanelHeading>
      <Card className="p-5">
        {rows.length === 0 ? <p className="text-sm text-muted">{t('InviteCounts.none')}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-start text-xs uppercase tracking-wider text-muted">
              <th className="py-2 font-normal">{t('InviteCounts.member')}</th>
              <th className="py-2 text-end font-normal">{t('InviteCounts.invited')}</th>
              <th className="py-2 text-end font-normal">{t('InviteCounts.becameMembers')}</th>
            </tr></thead>
            <tbody className="divide-y divide-line border-t border-line">
              {rows.map((r) => (
                <tr key={r.memberId}>
                  <td className="py-2">{r.name} <span dir="ltr" className="text-muted">@{r.handle}</span></td>
                  <td className="py-2 text-end tabular-nums">{fmtNumber(r.invited)}</td>
                  <td className="py-2 text-end tabular-nums">{fmtNumber(r.becameMembers)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </section>
  );
}
