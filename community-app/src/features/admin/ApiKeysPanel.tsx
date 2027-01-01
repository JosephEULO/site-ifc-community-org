import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  API_KEYS_ADMIN_ONLY, API_KEYS_IS_DEMO, apiKeysStatus, BUILT_IN_KEYS, checkIntegration, customNameProblem, keyValueProblem, removeApiKey, saveApiKey,
  KEY_HELP, SERVICES, STRIPE_LINKS, type ApiKeysStatus, type BuiltInKey, type KeyLink, type SavedKey,
} from '@/core/apiKeys';
import { getStripeStatus } from '@/core/billing';
import { longDate } from './adminFormat';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton, TextArrow } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { EmailSendersCard } from './EmailSendersCard';
import { useAdminMutation } from './useAdminMutation';
import { useT } from '@/core/i18n';

/**
 * Admin, API keys (Super Admin): keys for the tools the site uses, kept encrypted on the server. Only each key's last 4
 * characters ever come back. A key saved here comes first; a key set as a Supabase secret still works when none is saved.
 */
export function ApiKeysPanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['api-keys', version], queryFn: () => apiKeysStatus(viewer), placeholderData: keepPreviousData });
  const headingId = useId();
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>{t('ApiKeysPanel.adminOnly', { defaultValue: API_KEYS_ADMIN_ONLY })}</Notice>;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">{t('ApiKeysPanel.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {t('ApiKeysPanel.intro')}
          </p>
        </div>
        {API_KEYS_IS_DEMO && <MockBadge>{t('keysNotKept')}</MockBadge>}
      </div>
      <EmailSendersCard />
      {SERVICES.map((s) => <ServiceCard key={s.id} service={s} status={data} />)}
      <StripeCard />
      <CustomKeys status={data} />
    </section>
  );
}

function ServiceCard({ service, status }: { service: (typeof SERVICES)[number]; status: ApiKeysStatus }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const check = useAdminMutation(() => checkIntegration(viewer, service.id));
  const last = status.checks[service.id];
  const keys = BUILT_IN_KEYS.filter((k) => k.service === service.id);
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{service.label}</h3>
        <p className="mt-1 text-sm text-muted">{t(`apiKeys.services.${service.id}.about`, { defaultValue: service.about })}</p>
        <KeyLinks links={service.links} keyPrefix={`apiKeys.services.${service.id}.links`} />
      </div>
      <ul className="flex flex-col gap-4">
        {keys.map((k) => <li key={k.name}><KeyRow rule={k} saved={status.keys.find((x) => x.name === k.name)} /></li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button type="button" variant="secondary" onClick={() => check.run(undefined)} disabled={check.pending} aria-label={t('ServiceCard.checkLabel', { service: service.label })}>
          {check.pending ? t('ServiceCard.checking') : t('ServiceCard.check')}
        </Button>
        <p role="status" className={last ? (last.ok ? 'text-sm text-success' : 'text-sm text-danger') : 'text-sm text-muted'}>
          {last ? t(last.ok ? 'ServiceCard.connected' : 'ServiceCard.notWorking', { message: last.message, date: longDate(last.checkedAt) }) : service.id === 'agora' || service.id === 'zoom' || service.id === 'posthog' || service.id === 'cloudflare_web_analytics' ? t('ServiceCard.shapeOnly', { service: service.label }) : t('ServiceCard.notChecked')}
        </p>
      </div>
      <Errors errors={check.errors} />
    </Card>
  );
}

function KeyRow({ rule, saved }: { rule: BuiltInKey; saved?: SavedKey }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const id = useId();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAdminMutation((v: string) => saveApiKey(viewer, rule.name, v), () => setValue(''));
  const remove = useAdminMutation(() => removeApiKey(viewer, rule.name));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = keyValueProblem(rule.name, value);
    // The format problem for this key, in the reader's language (the English comes from core/apiKeys).
    const p = found && found === rule.problem ? t(`apiKeys.keys.${rule.name}.problem`, { defaultValue: found }) : found;
    setProblem(p);
    if (!p) save.run(value);
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={submit} aria-label={`${t(`apiKeys.keys.${rule.name}.label`, { defaultValue: rule.label })} (${rule.name})`}>
      <label htmlFor={id} className={labelClass}>
        {t(`apiKeys.keys.${rule.name}.label`, { defaultValue: rule.label })} <span className="break-all font-mono text-xs normal-case tracking-normal text-muted">{rule.name}</span>
      </label>
      <p className="text-sm">{saved ? (saved.hint ? t('KeyRow.savedEnding', { hint: saved.hint, date: longDate(saved.updatedAt) }) : t('KeyRow.saved', { date: longDate(saved.updatedAt) })) : t('KeyRow.notSaved')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} className={`${inputClass} min-w-0 flex-1`} type="password" value={value} onChange={(e) => { setValue(e.target.value); setProblem(null); }}
          autoComplete="off" spellCheck={false} placeholder={saved ? t('KeyRow.replacePlaceholder') : t('KeyRow.pastePlaceholder')} aria-describedby={`${id}-help`} />
        <Button type="submit" disabled={save.pending || !value.trim()}>{saved ? t('KeyRow.replace') : t('common:save')}</Button>
        {saved && <Button type="button" variant="ghost" onClick={() => remove.run(undefined)} disabled={remove.pending} aria-label={t('KeyRow.removeLabel', { name: rule.name })}>{t('common:remove')}</Button>}
      </div>
      <p id={`${id}-help`} className="text-xs text-muted">{t(`apiKeys.keys.${rule.name}.help`, { defaultValue: rule.help })}</p>
      <KeyHelp name={rule.name} />
      <Errors errors={problem ? [problem, ...save.errors] : [...save.errors, ...remove.errors]} />
    </form>
  );
}

/** Under each key box (Joey, Nov 16): where to get the value, on the provider's own site, and the steps there. */
function KeyHelp({ name }: { name: string }) {
  const { t } = useT('admin');
  const help = KEY_HELP[name];
  if (!help) return null;
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface px-3 py-2.5 text-xs" aria-label={t('KeyHelp.label', { name })} role="group">
      {help.link && (
        <a href={help.link.url} target="_blank" rel="noopener noreferrer" className="font-medium text-tungsten underline-offset-4 hover:underline">
          {t('KeyHelp.getIt', { label: t(`apiKeys.keys.${name}.link`, { defaultValue: help.link.label }) })} <TextArrow to="out" /><span className="sr-only"> {t('newTab')}</span>
        </a>
      )}
      <ol className="mt-1.5 list-decimal space-y-0.5 ps-5 text-muted">
        {help.steps.map((step, i) => <li key={step}>{t(`apiKeys.keys.${name}.steps.${i}`, { defaultValue: step })}</li>)}
      </ol>
    </div>
  );
}

function StripeCard() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: stripe } = useQuery({ queryKey: ['stripe-status', version], queryFn: () => getStripeStatus(viewer) });
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-2 p-5">
      <h3 id={headingId} className="font-display text-2xl">Stripe</h3>
      <p className="text-sm text-muted">{t('StripeCard.intro')}</p>
      <KeyLinks links={STRIPE_LINKS} keyPrefix="apiKeys.stripeLinks" />
      <p className="text-sm">
        {stripe?.secretKeySaved ? (stripe.mode ? t(stripe.mode === 'live' ? 'StripeCard.connectedLive' : 'StripeCard.connectedTest', { hint: stripe.secretKeyHint }) : t('StripeCard.connected', { hint: stripe.secretKeyHint })) : t('StripeCard.notConnected')}
      </p>
      <Link to="/admin?tab=billing" className="self-start text-sm font-medium text-tungsten underline-offset-4 hover:underline">{t('StripeCard.manage')}</Link>
    </Card>
  );
}

function CustomKeys({ status }: { status: ApiKeysStatus }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { name: useId(), value: useId() };
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const save = useAdminMutation((a: { name: string; value: string }) => saveApiKey(viewer, a.name, a.value, true), () => { setName(''); setValue(''); });
  const remove = useAdminMutation((n: string) => removeApiKey(viewer, n));
  const custom = status.keys.filter((k) => k.service === 'custom');
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = [customNameProblem(name), keyValueProblem('', value)].filter((x): x is string => Boolean(x));
    setProblems(p);
    if (!p.length) save.run({ name: name.trim().toUpperCase(), value });
  }
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{t('CustomKeys.title')}</h3>
        <p className="mt-1 text-sm text-muted">{t('CustomKeys.intro')}</p>
      </div>
      {custom.length ? (
        <ul aria-label={t('CustomKeys.title')} className="flex flex-col divide-y divide-line">
          {custom.map((k) => (
            <li key={k.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 break-words"><span className="break-all font-mono">{k.name}</span> <span className="text-muted">· {k.hint ? t('CustomKeys.savedEnding', { hint: k.hint, date: longDate(k.updatedAt) }) : t('CustomKeys.saved', { date: longDate(k.updatedAt) })}</span></span>
              <Button type="button" variant="ghost" onClick={() => remove.run(k.name)} disabled={remove.pending} aria-label={t('KeyRow.removeLabel', { name: k.name })}>{t('common:remove')}</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">{t('CustomKeys.none')}</p>}
      <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end" onSubmit={submit} aria-label={t('CustomKeys.add')}>
        <label htmlFor={ids.name} className={labelClass}>{t('CustomKeys.name')}{/* i18n-ignore: the placeholder below is a key name, not wording */}
          <input id={ids.name} className={`${inputClass} font-mono`} value={name} onChange={(e) => { setName(e.target.value.toUpperCase()); setProblems([]); }} placeholder="MY_TOOL_API_KEY" autoComplete="off" spellCheck={false} />
        </label>
        <label htmlFor={ids.value} className={labelClass}>{t('CustomKeys.value')}
          <input id={ids.value} className={inputClass} type="password" value={value} onChange={(e) => { setValue(e.target.value); setProblems([]); }} autoComplete="off" spellCheck={false} />
        </label>
        <Button type="submit" disabled={save.pending}>{t('CustomKeys.add')}</Button>
      </form>
      <Errors errors={[...problems, ...save.errors, ...remove.errors]} />
    </Card>
  );
}


/** Where a service's keys are made (Joey, 2026-11-14), opening in a new tab. */
export function KeyLinks({ links, keyPrefix }: { links: KeyLink[]; /** Where each label's words are in admin.json (prefix.0, prefix.1, ...). */ keyPrefix?: string }) {
  const { t } = useT('admin');
  if (!links.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {links.map((l, i) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noopener noreferrer" className="font-medium text-tungsten underline-offset-4 hover:underline">
            {keyPrefix ? t(`${keyPrefix}.${i}`, { defaultValue: l.label }) : l.label} <TextArrow to="out" /><span className="sr-only"> {t('newTab')}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
