/**
 * Pieces shared by the sign-in, join and password screens: the page frame, the password field with
 * its rules, the official Google, Facebook and Apple buttons and the passkey button, and how the preview's demo answers are shown.
 */
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { BACKEND, IS_LIVE, demoAuthMessage, startOAuth } from '@/core/api';
import { APPLE_PROVIDER, MIN_PASSWORD_LENGTH, OAUTH_PROVIDERS, enabledOAuthProviders, oauthComingSoon, type OAuthProvider } from '@/core/auth/account';
import { getSignInOptions, passkeysSupported, signInWithPasskey } from '@/core/auth/signInMore';
import { markFacebookSignInStarted } from '@/core/auth/facebookEmail';
import { t as translate, useT } from '@/core/i18n';
import { Card, Field, inputClass } from '@/design-system';
import { AppleMark, FacebookMark, GoogleMark, PasskeyMark } from './BrandMarks';

/** Each provider's own mark, beside its words on the official button. */
const BRAND_MARK: Record<OAuthProvider, (props: { className?: string }) => React.ReactElement> = { google: GoogleMark, facebook: FacebookMark, apple: AppleMark };

/** True when the only answer is the preview's "this uses demo accounts" note, not a real problem. */
export const isDemoAnswer = (errors: string[]) => errors.length === 1 && errors[0] === demoAuthMessage();

export const callbackUrl = (path = '/auth/callback') => (typeof window === 'undefined' ? undefined : `${window.location.origin}${path}`);

export function AuthLayout({ eyebrow, title, intro, children, footer }: { eyebrow: string; title: string; intro?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <p className="label-caps text-tungsten">{eyebrow}</p>
        <h1 className="mt-2 break-words font-display text-4xl leading-[1.05] sm:text-5xl">{title}</h1>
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
    { label: translate('account:PasswordField.ruleLength', { n: MIN_PASSWORD_LENGTH }), met: password.length >= MIN_PASSWORD_LENGTH },
    { label: translate('account:PasswordField.ruleMix'), met: /[A-Za-z]/.test(password) && /[0-9]/.test(password) },
  ];
}

export function PasswordField({ label, name, value, onChange, error, autoComplete, showRules = false }: {
  label: string; name?: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: 'current-password' | 'new-password'; showRules?: boolean;
}) {
  const { t } = useT('account');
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
              className={clsx(inputClass, 'pe-20')}
            />
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-label={visible ? t('PasswordField.hidePassword') : t('PasswordField.showPassword')}
              className="label-caps absolute inset-y-0 end-0 px-3 text-[10px] text-muted hover:text-tungsten"
            >
              {visible ? t('PasswordField.hide') : t('PasswordField.show')}
            </button>
          </div>
          {showRules && (
            <ul id={rulesId} className="mt-2 flex flex-col gap-1 text-xs" aria-label={t('PasswordField.rules')}>
              {passwordRules(value).map((r) => (
                <li key={r.label} className={clsx('flex items-center gap-2', r.met ? 'text-success' : 'text-muted')}>
                  <span aria-hidden className={clsx('grid size-4 place-items-center rounded-full border text-[9px]', r.met ? 'border-success' : 'border-line')}>{r.met ? '✓' : ''}</span>
                  {r.label}<span className="sr-only">{r.met ? t('PasswordField.done') : t('PasswordField.notYet')}</span>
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
/**
 * `beforeStart` runs first and can stop the sign-in (the Join page uses it to ask for the Terms before leaving for
 * Google or Facebook). `onStarted` runs only once the provider's sign-in has really begun, just before the redirect.
 */
/** join: Join's buttons. On Cloudflare only these may make an account (the data service reads join=1 in the address to
 * come back to); from Sign in, Google, Facebook or Apple with no account comes back as no_account. */
export function OAuthButtons({ verb, join, beforeStart, onStarted }: { verb?: string; join?: boolean; beforeStart?: (provider: OAuthProvider) => boolean; onStarted?: (provider: OAuthProvider) => void }) {
  const { t } = useT('account');
  const { data: more } = useSignInOptions();
  // Apple joins Google and Facebook only while its switch is on (Cloudflare only); it never shows as "coming soon".
  const providers = more?.apple ? [...OAUTH_PROVIDERS, APPLE_PROVIDER] : OAUTH_PROVIDERS;
  const enabled: OAuthProvider[] = more?.apple ? [...enabledOAuthProviders(), 'apple'] : enabledOAuthProviders();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);

  async function go(id: OAuthProvider, label: string) {
    setMessage(null);
    if (beforeStart && !beforeStart(id)) return;
    if (IS_LIVE && !enabled.includes(id)) return setMessage(oauthComingSoon(label));
    setBusy(id);
    const result = await startOAuth(id, callbackUrl(join && BACKEND === 'cloudflare' ? '/auth/callback?join=1' : undefined));
    setBusy(null);
    if (!result.ok) return setMessage(result.errors[0] ?? oauthComingSoon(label));
    onStarted?.(id);
    // Facebook email fallback: only this tab may finish a Facebook sign-in that comes back without an email.
    if (id === 'facebook') markFacebookSignInStarted();
    window.location.assign(result.value.url);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* One under the other, full width, so each company's button keeps its own shape and words on a phone. */}
      <div className="flex flex-col gap-3">
        {providers.map((p) => {
          const on = enabled.includes(p.id);
          const Mark = BRAND_MARK[p.id];
          return (
            <button
              key={p.id}
              type="button"
              data-provider={p.id}
              onClick={() => void go(p.id, p.label)}
              disabled={busy !== null}
              className={clsx('signin-brand', `signin-brand-${p.id}`)}
            >
              <Mark className="signin-brand-mark" />
              <span>{t('OAuthButtons.withProvider', { verb: verb ?? t('OAuthButtons.continue'), provider: p.label })}</span>
              {!on && <span className="signin-brand-soon">{t('OAuthButtons.comingSoon')}</span>}
            </button>
          );
        })}
      </div>
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

/** Which of passkeys and Apple the data service has switched on (both off elsewhere). */
export const useSignInOptions = () => useQuery({ queryKey: ['sign-in-options'], queryFn: getSignInOptions, staleTime: 60_000 });

/** "Sign in with a passkey": only while the passkeys switch is on and this browser can use one. */
export function PasskeySignInButton({ onSignedIn, onFrontSite }: { onSignedIn: () => void | Promise<void>; onFrontSite?: () => void }) {
  const { t } = useT('account');
  const { data: more } = useSignInOptions();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!more?.passkeys || !passkeysSupported()) return null;
  async function go() {
    setMessage(null);
    setBusy(true);
    const r = await signInWithPasskey();
    setBusy(false);
    if (!r.ok && r.frontSite && onFrontSite) return onFrontSite();
    if (!r.ok) return setMessage(r.errors[0] ?? null);
    await onSignedIn();
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={() => void go()} disabled={busy} data-provider="passkey"
        className="signin-brand signin-brand-passkey">
        <PasskeyMark className="signin-brand-mark" />
        <span>{busy ? t('PasskeySignIn.waiting') : t('PasskeySignIn.button')}</span>
      </button>
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

export function OrDivider() {
  const { t } = useT('account');
  return (
    <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted" aria-hidden>
      <span className="h-px flex-1 bg-line" />{t('OrDivider.or')}<span className="h-px flex-1 bg-line" />
    </div>
  );
}
