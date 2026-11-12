/**
 * Pieces shared by the sign-in, join and password screens: the page frame, the password field with
 * its rules, the Google and Facebook buttons, and how the preview's demo answers are shown.
 */
import clsx from 'clsx';
import { useId, useState } from 'react';
import { BACKEND, DEMO_AUTH_MESSAGE, startOAuth } from '@/core/api';
import { MIN_PASSWORD_LENGTH, OAUTH_PROVIDERS, enabledOAuthProviders, oauthComingSoon, type OAuthProvider } from '@/core/auth/account';
import { Card, Field, inputClass } from '@/design-system';

/** True when the only answer is the preview's "this uses demo accounts" note, not a real problem. */
export const isDemoAnswer = (errors: string[]) => errors.length === 1 && errors[0] === DEMO_AUTH_MESSAGE;

export const callbackUrl = (path = '/auth/callback') => (typeof window === 'undefined' ? undefined : `${window.location.origin}${path}`);

export function AuthLayout({ eyebrow, title, intro, children, footer }: { eyebrow: string; title: string; intro?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <p className="label-caps text-tungsten">{eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl leading-[1.05] sm:text-5xl">{title}</h1>
        {intro && <div className="mt-2 text-muted">{intro}</div>}
      </div>
      <Card className="flex flex-col gap-5 p-6 sm:p-8">{children}</Card>
      {footer && <div className="text-center text-sm text-muted">{footer}</div>}
    </div>
  );
}

/** The password rules from account.ts, ticked off as they're met. */
export function passwordRules(password: string) {
  return [
    { label: `At least ${MIN_PASSWORD_LENGTH} characters`, met: password.length >= MIN_PASSWORD_LENGTH },
    { label: 'Letters and numbers', met: /[A-Za-z]/.test(password) && /[0-9]/.test(password) },
  ];
}

export function PasswordField({ label, name, value, onChange, error, autoComplete, showRules = false }: {
  label: string; name?: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: 'current-password' | 'new-password'; showRules?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const rulesId = useId();
  return (
    <Field label={label} error={error}>
      {({ id, describedBy, invalid }) => (
        <>
          <div className="relative">
            <input
              id={id}
              name={name}
              type={visible ? 'text' : 'password'}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              autoComplete={autoComplete}
              aria-invalid={invalid}
              aria-describedby={[describedBy, showRules ? rulesId : undefined].filter(Boolean).join(' ') || undefined}
              className={clsx(inputClass, 'pr-20')}
            />
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-pressed={visible}
              className="label-caps absolute inset-y-0 right-0 px-3 text-[10px] text-muted hover:text-tungsten"
            >
              {visible ? 'Hide' : 'Show'}<span className="sr-only"> password</span>
            </button>
          </div>
          {showRules && (
            <ul id={rulesId} className="mt-2 flex flex-col gap-1 text-xs" aria-label="Password rules">
              {passwordRules(value).map((r) => (
                <li key={r.label} className={clsx('flex items-center gap-2', r.met ? 'text-success' : 'text-muted')}>
                  <span aria-hidden className={clsx('grid size-4 place-items-center rounded-full border text-[9px]', r.met ? 'border-success' : 'border-line')}>{r.met ? '✓' : ''}</span>
                  {r.label}<span className="sr-only">{r.met ? ': done' : ': not yet'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Field>
  );
}

/**
 * "Continue with Google / Facebook". While a provider is off (no sign-in app yet) the button says
 * it's coming soon; in the preview it explains the demo accounts, as the mock's startOAuth() does.
 */
export function OAuthButtons({ verb = 'Continue' }: { verb?: string }) {
  const enabled = enabledOAuthProviders();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);

  async function go(id: OAuthProvider, label: string) {
    setMessage(null);
    if (BACKEND === 'supabase' && !enabled.includes(id)) return setMessage(oauthComingSoon(label));
    setBusy(id);
    const result = await startOAuth(id, callbackUrl());
    setBusy(null);
    if (!result.ok) return setMessage(result.errors[0] ?? oauthComingSoon(label));
    window.location.assign(result.value.url);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {OAUTH_PROVIDERS.map((p) => {
          const on = enabled.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => void go(p.id, p.label)}
              disabled={busy !== null}
              className="flex items-center justify-center gap-2 border border-line bg-surface-2 px-4 py-3 text-sm transition hover:border-tungsten disabled:opacity-60"
            >
              <span>{verb} with {p.label}</span>
              {!on && <span className="border border-line px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.14em] text-muted">Coming soon</span>}
            </button>
          );
        })}
      </div>
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted" aria-hidden>
      <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
    </div>
  );
}
