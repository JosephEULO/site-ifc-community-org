import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BACKEND, IS_LIVE, getOnboarding, getSessionViewer, isModuleOn, signIn, signOut, startEmailCode } from '@/core/api';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { useLiveSession } from '@/core/auth/liveSession';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, ErrorList, Notice, TextField } from '@/design-system';
import { useT } from '@/core/i18n';
import { AuthLayout, OAuthButtons, OrDivider, PasskeySignInButton, PasswordField, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';
import { EmailCodeStep } from './EmailCode';
import { FrontSiteStep } from './FrontSiteStep';
import { currentChapterSlug, signupUrl } from '@/core/chapters';
import { clearSessionExpired, useSessionExpiry } from '@/core/api/sessionExpiry';

/** In the preview: the demo accounts, one tap each (the same ones as the switcher at the top right). */
function DemoAccountPicker() {
  const { t } = useT('account');
  const setAccount = useSession((s) => s.setAccount);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">{t('DemoAccountPicker.tryAs')}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {demoAccounts.filter((a) => a.memberId).map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => { setAccount(a.id); void queryClient.invalidateQueries(); navigate('/'); }}
              className="w-full border border-line bg-surface-2 px-3 py-2 text-start text-sm transition hover:border-tungsten"
            >
              <span className="block font-medium">{a.label}</span>
              <span className="block text-xs text-muted">{a.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SignInPage() {
  const { t } = useT('account');
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLiveViewer = useLiveSession((s) => s.setViewer);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Cloudflare: no passwords. The address gets a 6-digit code, and the code signs you in.
  const byCode = BACKEND === 'cloudflare';
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  // A passkey no account has (switch signin_to_front_site): only offers the main site, since only a member can have made it.
  const [offerFrontSite, setOfferFrontSite] = useState(false);
  useSession((s) => s.storeVersion); // re-reads the switches when they change
  // Audit M3: sent here because the session ended (too old, or idle too long).
  const expired = useSessionExpiry((s) => s.notice);

  if (viewer.member) {
    return (
      <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={t('SignInPage.signedInTitle')} intro={t('SignInPage.signedInAs', { name: viewer.member.displayName, handle: viewer.member.handle })}>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/">{t('SignInPage.goToFeed')}</ButtonLink>
          <Button type="button" variant="secondary" onClick={async () => { await signOut(); await queryClient.invalidateQueries(); }}>{t('SignInPage.signOut')}</Button>
        </div>
      </AuthLayout>
    );
  }

  // Load who signed in before moving on, so the next page already knows them.
  async function afterSignIn() {
    clearSessionExpired();
    const signedIn = await getSessionViewer();
    if (IS_LIVE) setLiveViewer(signedIn);
    await queryClient.invalidateQueries();
    const setup = await getOnboarding(signedIn);
    navigate(setup?.next ? '/welcome' : '/');
  }

  if (offerFrontSite) return <FrontSiteStep onSignIn={() => setOfferFrontSite(false)} />;

  if (byCode && codeSentTo) {
    // No account for this address: nothing was made. Join, with the address filled in and the same code carried along (in
    // this tab's memory only), so ticking the Terms box is the one step between them and the account.
    return <EmailCodeStep email={codeSentTo} onSignedIn={afterSignIn} onChangeEmail={() => setCodeSentTo(null)}
      onNoAccount={(code) => navigate(`/join?email=${encodeURIComponent(codeSentTo)}`, { state: { provenCode: code } })} />;
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setPending(true);
    const result = await startEmailCode(email);
    setPending(false);
    if (!result.ok) return setErrors(result.errors);
    setCodeSentTo(email.trim().toLowerCase());
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setDemo(null);
    setPending(true);
    const result = await signIn(email, password);
    setPending(false);
    if (!result.ok) {
      if (isDemoAnswer(result.errors)) return setDemo(result.errors[0]!);
      return setErrors(result.errors);
    }
    await afterSignIn();
  }

  return (
    <AuthLayout
      eyebrow={t('SignInPage.eyebrow')}
      title={t('SignInPage.title')}
      intro={byCode ? t('SignInPage.codeIntro') : t('SignInPage.intro')}
      footer={<>{t('SignInPage.newHere')} {isModuleOn('signin_to_front_site')
        ? <a href={signupUrl('open', currentChapterSlug())} className="text-tungsten">{t('FrontSiteStep.request')}</a>
        : <Link to="/join" className="text-tungsten hover:underline">{t('SignInPage.join')}</Link>}</>}
    >
      {expired && <Notice><p role="status">{t('SignInPage.sessionExpired')}</p></Notice>}
      <OAuthButtons />
      <PasskeySignInButton onSignedIn={afterSignIn} onFrontSite={() => setOfferFrontSite(true)} />
      <OrDivider />
      {byCode ? (
        <form onSubmit={sendCode} noValidate className="flex flex-col gap-4">
          <TextField label={t('SignInPage.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <HumanCheck action="signin" />
          <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? t('SignInPage.sending') : t('SignInPage.sendCode')}</Button></div>
          <ErrorList errors={errors} />
        </form>
      ) : (
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label={t('SignInPage.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label={t('ChoosePassword.password')} autoComplete="current-password" value={password} onChange={setPassword} />
        <HumanCheck action="signin" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/forgot-password" className="text-sm text-tungsten hover:underline">{t('SignInPage.forgot')}</Link>
          <Button type="submit" disabled={pending}>{pending ? t('SignInPage.signingIn') : t('SignInPage.title')}</Button>
        </div>
        <ErrorList errors={errors} />
      </form>
      )}
      {demo && (
        <Notice>
          <p>{demo}</p>
          <div className="mt-3"><DemoAccountPicker /></div>
        </Notice>
      )}
    </AuthLayout>
  );
}
