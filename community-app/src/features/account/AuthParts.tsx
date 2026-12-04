/**
 * Pieces shared by the sign-in, join and password screens: the page frame, the password field with
 * its rules, the Google and Facebook buttons, and how the preview's demo answers are shown.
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
import { BrandMark, PasskeyIcons, providerButtonClass, providerButtonStyle, useBrandFonts } from './ProviderButton';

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
  useBrandFonts();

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

  // Joey's design F (Dec 4, 2026), the same on every ifc site: Apple, Google, Facebook, then the passkey button, each
  // full width and as tall as "Email me a code", in each brand's own colors and wording ("Continue with ...").
  const ordered = [...providers].sort((a, b) => PROVIDER_ORDER.indexOf(a.id) - PROVIDER_ORDER.indexOf(b.id));
  return (
    <div className="flex flex-col gap-2.5">
      {ordered.map((p) => {
        const on = enabled.includes(p.id);
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => void go(p.id, p.label)}
            disabled={busy !== null}
            className={providerButtonClass(p.id)}
            style={providerButtonStyle(p.id)}
          >
            <BrandMark provider={p.id} />
            <span>{t('OAuthButtons.withProvider', { verb: verb ?? t('OAuthButtons.continue'), provider: p.label })}</span>
            {!on && <span className="rounded border border-current px-1.5 py-px font-sans text-[9px] font-semibold uppercase tracking-[0.14em] opacity-70">{t('OAuthButtons.comingSoon')}</span>}
          </button>
        );
      })}
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

/** Top to bottom on every sign-in screen (design F). */
const PROVIDER_ORDER: OAuthProvider[] = ['apple', 'google', 'facebook'];

/** Which of passkeys and Apple the data service has switched on (both off elsewhere). */
export const useSignInOptions = () => useQuery({ queryKey: ['sign-in-options'], queryFn: getSignInOptions, staleTime: 60_000 });

/** "Continue with a passkey": only while the passkeys switch is on and this browser can use one. */
export function PasskeySignInButton({ onSignedIn }: { onSignedIn: () => void | Promise<void> }) {
  const { t } = useT('account');
  const { data: more } = useSignInOptions();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tip, setTip] = useState(false);
  // Escape hides the note until the pointer leaves or focus moves on (WCAG 1.4.13, Code check L1).
  const [dismissed, setDismissed] = useState(false);
  const tipId = useId();
  if (!more?.passkeys || !passkeysSupported()) return null;
  async function go() {
    setMessage(null);
    setBusy(true);
    const r = await signInWithPasskey();
    setBusy(false);
    if (!r.ok) return setMessage(r.errors[0] ?? null);
    await onSignedIn();
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="group relative" onKeyDown={(e) => { if (e.key === 'Escape') { setTip(false); setDismissed(true); } }}
        onMouseLeave={() => setDismissed(false)} onBlur={() => setDismissed(false)}>
        <div id={tipId} role="tooltip"
          className={clsx('absolute inset-x-0 bottom-[calc(100%+10px)] z-10 rounded-[10px] bg-[#F4EFE6] px-3.5 py-3 text-sm leading-snug text-[#1A1405] shadow-lg shadow-black/50 transition-opacity motion-reduce:transition-none group-hover:visible group-hover:opacity-100 group-has-[:focus-visible]:visible group-has-[:focus-visible]:opacity-100',
            tip ? 'visible opacity-100' : 'invisible opacity-0', dismissed && '!invisible !opacity-0')}>
          <b className="block">{t('PasskeySignIn.tipTitle')}</b>{t('PasskeySignIn.tipBody')}
        </div>
        <button type="button" onClick={() => void go()} disabled={busy} aria-describedby={tipId} className={providerButtonClass('passkey')}>
          <PasskeyIcons />
          <span>{busy ? t('PasskeySignIn.waiting') : t('PasskeySignIn.button')}</span>
          <span className="w-[18px]" aria-hidden />
        </button>
        {/* On a phone there's no hover: this little "?" opens the note without starting a sign-in. */}
        <button type="button" onClick={() => setTip((v) => !v)} onBlur={() => setTip(false)} aria-expanded={tip} aria-controls={tipId}
          aria-label={t('PasskeySignIn.whatIs')}
          className="absolute right-3 top-1/2 grid h-[26px] w-[26px] -translate-y-1/2 place-items-center rounded-full text-gold hover:bg-gold/10 focus-visible:outline-2 focus-visible:outline-gold">
          <span className="grid h-[18px] w-[18px] place-items-center rounded-full border border-current text-[11px] leading-none" aria-hidden>?</span>
        </button>
      </div>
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
