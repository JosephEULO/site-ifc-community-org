import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BACKEND, getAccountSession, getOnboarding, getSessionViewer, requestPasswordReset, setNewPassword, startEmailCode } from '@/core/api';
import { facebookPendingInfo, finishFacebookEmail, takeFacebookPending } from '@/core/auth/facebookEmail';
import { EmailCodeStep } from './EmailCode';
import { FrontSiteStep, goToFrontSite, LeavingForFrontSite } from './FrontSiteStep';
import { RESET_PASSWORD_PATH, passwordProblems } from '@/core/auth/account';
import { useLiveSession } from '@/core/auth/liveSession';
import { Button, ButtonLink, ErrorList, Notice, Skeleton, TextField } from '@/design-system';
import { Trans, useT } from '@/core/i18n';
import { handoffError, handoffToFrontSite, plainError } from '@/core/api/cloudflareClient';
import { AuthLayout, PasswordField, callbackUrl, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';

/** Step one of a reset: ask for the email. The answer is the same whether or not it has an account. */
export function ForgotPasswordPage() {
  const { t } = useT('account');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setPending(true);
    const result = await requestPasswordReset(email, callbackUrl(RESET_PASSWORD_PATH));
    setPending(false);
    if (!result.ok) return setErrors(result.errors);
    setSent(email.trim());
  }

  return (
    <AuthLayout
      eyebrow={t('SignInPage.yourAccount')}
      title={t('SignInPage.forgot')}
      intro={t('ForgotPasswordPage.intro')}
      footer={<Link to="/sign-in" className="text-tungsten hover:underline">{t('ForgotPasswordPage.back')}</Link>}
    >
      {sent ? (
        <Notice tone="success">
          <p><Trans t={t} i18nKey="ForgotPasswordPage.sent" values={{ email: sent }} components={{ b: <strong className="break-all" /> }} /></p>
          {BACKEND === 'mock' && <p className="mt-2 text-muted">{t('ForgotPasswordPage.demo')}</p>}
        </Notice>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField label={t('SignInPage.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={errors.length > 0} />
          <ErrorList errors={errors} />
          <HumanCheck action="reset" />
          <Button type="submit" disabled={pending} className="self-end">{pending ? t('ForgotPasswordPage.sending') : t('ForgotPasswordPage.send')}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

/** Step two: the reset link signs you in for a moment, and you choose a new password here. */
export function ResetPasswordPage() {
  const { t } = useT('account');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  const problems = passwordProblems(password);
  const mismatch = again !== password ? t('ChoosePassword.mismatch') : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setDemo(null);
    if (problems.length || mismatch) return setShowErrors(true);
    setPending(true);
    const result = await setNewPassword(password);
    setPending(false);
    if (result.ok) return setDone(true);
    if (isDemoAnswer(result.errors)) return setDemo(result.errors[0]!);
    setErrors(result.errors);
  }

  return (
    <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={t('ResetPasswordPage.title')}>
      {done ? (
        <>
          <Notice tone="success">{t('ResetPasswordPage.done')}</Notice>
          <ButtonLink to="/" className="self-start">{t('SignInPage.goToFeed')}</ButtonLink>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <PasswordField label={t('ResetPasswordPage.newPassword')} autoComplete="new-password" value={password} onChange={setPassword} showRules error={showErrors ? problems[0] : undefined} />
          <PasswordField label={t('ResetPasswordPage.again')} autoComplete="new-password" value={again} onChange={setAgain} error={showErrors ? mismatch : undefined} />
          <ErrorList errors={errors} />
          {demo && <Notice>{demo}</Notice>}
          <Button type="submit" disabled={pending} className="self-end">{pending ? t('common:saving') : t('ResetPasswordPage.save')}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

/**
 * Where Supabase sends people back after confirming their email or signing in with Google or
 * Facebook. Supabase reads the link itself; this page waits for the session, then goes to the
 * guided setup (or home, when it's done). A failed or expired link says so.
 */
/** The link expired or was used; worded at render time so it follows the language on screen. */
const EXPIRED = '\u0000expired';

export function AuthCallbackPage() {
  const { t } = useT('account');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLiveViewer = useLiveSession((s) => s.setViewer);
  const [problem, setProblem] = useState<string | null>(null);
  // Someone who starts, or finishes, at the main site goes there at once, or gets the choice (FrontSiteStep.tsx).
  const [frontSite, setFrontSite] = useState<'leaving' | 'offer' | null>(null);
  // Facebook signed the person in but kept their email back: ask for it (Facebook email fallback).
  const [fbPending] = useState(() => (BACKEND === 'cloudflare' ? takeFacebookPending() : null));

  async function finishSignIn() {
    const viewer = await getSessionViewer();
    setLiveViewer(viewer);
    await queryClient.invalidateQueries();
    const setup = await getOnboarding(viewer);
    navigate(setup?.next ? '/welcome' : '/', { replace: true });
  }

  useEffect(() => {
    if (BACKEND === 'mock' || fbPending) return;
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const error = params.get('error_description');
    if (error) return setProblem(error);
    // Cloudflare: Google or Facebook came back refused (joining closed, or a paused account).
    const refused = handoffError();
    const toFrontSite = refused ? handoffToFrontSite() : null;
    if (toFrontSite) return setFrontSite(goToFrontSite(toFrontSite) ? 'leaving' : 'offer');
    // Google or Facebook from Sign in, with no account yet: nothing was made. Join, where the Terms box comes first.
    if (refused === 'no_account') return void navigate('/join', { replace: true, state: { oauthNoAccount: true } });
    // member_actions: a suspended account gets the suspension notice, with the reason the sign-in brought back.
    if (refused === 'account_suspended') {
      const back = new URLSearchParams(window.location.hash.slice(1));
      const q = new URLSearchParams();
      if (back.get('ifc_reason')) q.set('reason', back.get('ifc_reason')!);
      if (back.get('ifc_until')) q.set('until', back.get('ifc_until')!);
      return void navigate(`/account-suspended${q.size ? `?${q}` : ''}`, { replace: true });
    }
    if (refused) return setProblem(plainError(refused));
    let cancelled = false;
    void (async () => {
      const session = await getAccountSession();
      if (cancelled) return;
      if (!session) return setProblem(EXPIRED);
      const viewer = await getSessionViewer();
      setLiveViewer(viewer);
      await queryClient.invalidateQueries();
      const setup = await getOnboarding(viewer);
      if (!cancelled) navigate(setup?.next ? '/welcome' : '/', { replace: true });
    })();
    return () => { cancelled = true; };
  }, [navigate, queryClient, setLiveViewer, fbPending]);

  if (frontSite === 'leaving') return <LeavingForFrontSite />;
  if (frontSite === 'offer') return <FrontSiteStep onSignIn={() => navigate('/sign-in', { replace: true })} />;
  if (fbPending) return <FacebookEmailStep pending={fbPending} onSignedIn={finishSignIn} />;

  if (BACKEND === 'mock') {
    return (
      <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={t('AuthCallbackPage.signingIn')}>
        <Notice>{t('AuthCallbackPage.demo')}</Notice>
        <ButtonLink to="/" className="self-start">{t('SignInPage.goToFeed')}</ButtonLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={problem ? t('AuthCallbackPage.failed') : t('AuthCallbackPage.signingIn')}>
      {problem ? (
        <>
          <ErrorList errors={[problem === EXPIRED ? t('AuthCallbackPage.expired') : problem]} />
          <div className="flex flex-wrap gap-3"><ButtonLink to="/sign-in">{t('SignInPage.title')}</ButtonLink><ButtonLink to="/forgot-password" variant="secondary">{t('AuthCallbackPage.newLink')}</ButtonLink></div>
        </>
      ) : (
        <div role="status" aria-label={t('AuthCallbackPage.signingIn')}><Skeleton className="h-12" /></div>
      )}
    </AuthLayout>
  );
}

/** Facebook kept the email back: type it, get the usual code, and the right code links Facebook (switch facebook_email_fallback). */
function FacebookEmailStep({ pending, onSignedIn }: { pending: string; onSignedIn: () => Promise<void> }) {
  const { t } = useT('account');
  const navigate = useNavigate();
  const [info, setInfo] = useState<{ firstName: string | null } | null | undefined>(pending === 'refused' ? null : undefined);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pending === 'refused') return;
    let on = true;
    void facebookPendingInfo(pending).then((r) => { if (on) setInfo(r); });
    return () => { on = false; };
  }, [pending]);

  if (sentTo) {
    // Started on Sign in with an email that has no account: nothing was made. Join, where the Terms box comes first.
    return <EmailCodeStep email={sentTo} onSignedIn={onSignedIn} onChangeEmail={() => setSentTo(null)} checkCode={(e, c) => finishFacebookEmail(pending, e, c)}
      onNoAccount={() => navigate('/join', { replace: true, state: { oauthNoAccount: true } })} />;
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    const r = await startEmailCode(email);
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    setSentTo(email.trim().toLowerCase());
  }
  if (info === null) {
    return (
      <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={t('AuthCallbackPage.failed')}>
        <ErrorList errors={[t('FacebookEmail.expired')]} />
        <ButtonLink to="/sign-in" className="self-start">{t('SignInPage.title')}</ButtonLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={info?.firstName ? t('FacebookEmail.titleNamed', { name: info.firstName }) : t('FacebookEmail.title')} intro={t('FacebookEmail.intro')}>
      <form onSubmit={send} noValidate className="flex flex-col gap-4">
        <TextField label={t('SignInPage.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <HumanCheck action="signin" />
        <ErrorList errors={errors} />
        <div className="flex justify-end"><Button type="submit" disabled={busy || !email.trim() || info === undefined}>{busy ? t('SignInPage.sending') : t('SignInPage.sendCode')}</Button></div>
      </form>
      <p className="text-xs text-muted">{t('FacebookEmail.why')}</p>
    </AuthLayout>
  );
}
