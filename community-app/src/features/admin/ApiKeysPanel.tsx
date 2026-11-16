import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  API_KEYS_ADMIN_ONLY, API_KEYS_IS_DEMO, apiKeysStatus, BUILT_IN_KEYS, checkIntegration, customNameProblem, keyValueProblem, removeApiKey, saveApiKey,
  KEY_HELP, SERVICES, STRIPE_LINKS, type ApiKeysStatus, type BuiltInKey, type KeyLink, type SavedKey,
} from '@/core/apiKeys';
import { getStripeStatus, shortDate } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

/**
 * Admin, API keys (Super Admin): keys for the tools the site uses, kept encrypted on the server. Only each key's last 4
 * characters ever come back. A key saved here comes first; a key set as a Supabase secret still works when none is saved.
 */
export function ApiKeysPanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['api-keys', version], queryFn: () => apiKeysStatus(viewer), placeholderData: keepPreviousData });
  const headingId = useId();
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>{API_KEYS_ADMIN_ONLY}</Notice>;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">API keys</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Keys for the tools the site uses. Each one is stored encrypted and never shown again: you only see its last 4 characters. Only the server uses them.
            A key saved here is used first; one set as a Supabase secret still works when nothing is saved here.
          </p>
        </div>
        {API_KEYS_IS_DEMO && <MockBadge>Preview: keys aren’t kept</MockBadge>}
      </div>
      {SERVICES.map((s) => <ServiceCard key={s.id} service={s} status={data} />)}
      <StripeCard />
      <CustomKeys status={data} />
    </section>
  );
}

function ServiceCard({ service, status }: { service: (typeof SERVICES)[number]; status: ApiKeysStatus }) {
  const { viewer } = useViewer();
  const headingId = useId();
  const check = useAdminMutation(() => checkIntegration(viewer, service.id));
  const last = status.checks[service.id];
  const keys = BUILT_IN_KEYS.filter((k) => k.service === service.id);
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{service.label}</h3>
        <p className="mt-1 text-sm text-muted">{service.about}</p>
        <KeyLinks links={service.links} />
      </div>
      <ul className="flex flex-col gap-4">
        {keys.map((k) => <li key={k.name}><KeyRow rule={k} saved={status.keys.find((x) => x.name === k.name)} /></li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button type="button" variant="secondary" onClick={() => check.run(undefined)} disabled={check.pending} aria-label={`Check connection: ${service.label}`}>
          {check.pending ? 'Checking…' : 'Check connection'}
        </Button>
        <p role="status" className={last ? (last.ok ? 'text-sm text-success' : 'text-sm text-danger') : 'text-sm text-muted'}>
          {last ? `${last.ok ? 'Connected' : 'Not working'}: ${last.message} (${shortDate(last.checkedAt)})` : service.id === 'agora' || service.id === 'zoom' || service.id === 'posthog' || service.id === 'cloudflare_web_analytics' ? `${service.label} can only be checked for the values’ shape.` : 'Not checked yet.'}
        </p>
      </div>
      <Errors errors={check.errors} />
    </Card>
  );
}

function KeyRow({ rule, saved }: { rule: BuiltInKey; saved?: SavedKey }) {
  const { viewer } = useViewer();
  const id = useId();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAdminMutation((v: string) => saveApiKey(viewer, rule.name, v), () => setValue(''));
  const remove = useAdminMutation(() => removeApiKey(viewer, rule.name));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = keyValueProblem(rule.name, value);
    setProblem(p);
    if (!p) save.run(value);
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={submit} aria-label={`${rule.label} (${rule.name})`}>
      <label htmlFor={id} className={labelClass}>
        {rule.label} <span className="font-mono text-xs normal-case tracking-normal text-muted">{rule.name}</span>
      </label>
      <p className="text-sm">{saved ? `Saved${saved.hint ? `, ending …${saved.hint}` : ''} (${shortDate(saved.updatedAt)})` : 'Not saved here. A server secret is used if one is set.'}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} className={`${inputClass} min-w-0 flex-1`} type="password" value={value} onChange={(e) => { setValue(e.target.value); setProblem(null); }}
          autoComplete="off" spellCheck={false} placeholder={saved ? 'Paste a new value to replace it' : 'Paste the value'} aria-describedby={`${id}-help`} />
        <Button type="submit" disabled={save.pending || !value.trim()}>{saved ? 'Replace' : 'Save'}</Button>
        {saved && <Button type="button" variant="ghost" onClick={() => remove.run(undefined)} disabled={remove.pending} aria-label={`Remove ${rule.name}`}>Remove</Button>}
      </div>
      <p id={`${id}-help`} className="text-xs text-muted">{rule.help}</p>
      <KeyHelp name={rule.name} />
      <Errors errors={problem ? [problem, ...save.errors] : [...save.errors, ...remove.errors]} />
    </form>
  );
}

/** Under each key box (Joey, Nov 16): where to get the value, on the provider's own site, and the steps there. */
function KeyHelp({ name }: { name: string }) {
  const help = KEY_HELP[name];
  if (!help) return null;
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface px-3 py-2.5 text-xs" aria-label={`Where to get ${name}`} role="group">
      {help.link && (
        <a href={help.link.url} target="_blank" rel="noopener noreferrer" className="font-medium text-tungsten underline-offset-4 hover:underline">
          Get it: {help.link.label} ↗<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-muted">
        {help.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
    </div>
  );
}

function StripeCard() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: stripe } = useQuery({ queryKey: ['stripe-status', version], queryFn: () => getStripeStatus(viewer) });
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-2 p-5">
      <h3 id={headingId} className="font-display text-2xl">Stripe</h3>
      <p className="text-sm text-muted">Stripe’s keys are kept the same way, with its webhook and connection check, in Admin, Billing.</p>
      <KeyLinks links={STRIPE_LINKS} />
      <p className="text-sm">
        {stripe?.secretKeySaved ? `Connected${stripe.mode ? ` (${stripe.mode} mode)` : ''}: secret key ending …${stripe.secretKeyHint}.` : 'Not connected yet.'}
      </p>
      <Link to="/admin?tab=billing" className="self-start text-sm font-medium text-tungsten underline-offset-4 hover:underline">Manage Stripe keys in Billing</Link>
    </Card>
  );
}

function CustomKeys({ status }: { status: ApiKeysStatus }) {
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
        <h3 id={headingId} className="font-display text-2xl">Custom keys</h3>
        <p className="mt-1 text-sm text-muted">For other tools added later. The site’s server functions can read them by name; nothing in the browser can.</p>
      </div>
      {custom.length ? (
        <ul aria-label="Custom keys" className="flex flex-col divide-y divide-line">
          {custom.map((k) => (
            <li key={k.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><span className="font-mono">{k.name}</span> <span className="text-muted">· saved{k.hint ? `, ending …${k.hint}` : ''} ({shortDate(k.updatedAt)})</span></span>
              <Button type="button" variant="ghost" onClick={() => remove.run(k.name)} disabled={remove.pending} aria-label={`Remove ${k.name}`}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No custom keys yet.</p>}
      <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end" onSubmit={submit} aria-label="Add a custom key">
        <label htmlFor={ids.name} className={labelClass}>Name
          <input id={ids.name} className={`${inputClass} font-mono`} value={name} onChange={(e) => { setName(e.target.value.toUpperCase()); setProblems([]); }} placeholder="MY_TOOL_API_KEY" autoComplete="off" spellCheck={false} />
        </label>
        <label htmlFor={ids.value} className={labelClass}>Value
          <input id={ids.value} className={inputClass} type="password" value={value} onChange={(e) => { setValue(e.target.value); setProblems([]); }} autoComplete="off" spellCheck={false} />
        </label>
        <Button type="submit" disabled={save.pending}>Add a custom key</Button>
      </form>
      <Errors errors={[...problems, ...save.errors, ...remove.errors]} />
    </Card>
  );
}


/** Where a service's keys are made (Joey, 2026-11-14), opening in a new tab. */
export function KeyLinks({ links }: { links: KeyLink[] }) {
  if (!links.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {links.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noopener noreferrer" className="font-medium text-tungsten underline-offset-4 hover:underline">
            {l.label} ↗<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
