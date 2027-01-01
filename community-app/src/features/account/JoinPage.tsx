import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { isInviteToken, onboardingInvitePreview, rememberedInvite, rememberInvite } from '@/core/onboardingSignups';
import { BACKEND, buildViewer, createDemoAccount, isModuleOn, signUp, verifyEmailCode } from '@/core/api';
import { claimReferral, forgetReferral, pendingReferral } from '@/core/billing';
import type { Viewer } from '@/core/types';
import { signUpSchema, type SignUpInput } from '@/core/auth/account';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, ErrorList, MockBadge, TextField } from '@/design-system';
import { Trans, useT } from '@/core/i18n';
import { useRefreshSession } from './SessionSync';
import { AuthLayout, OAuthButtons, OrDivider, PasswordField, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useAfterWrite } from '@/core/useAfterWrite';
import { acceptancesFor, recordPolicyAcceptances, rememberPendingAcceptance } from '@/core/legal';
import { TermsConsent, termsRequired } from '@/features/legal/LegalLinks';
import { leaveForFrontSite } from '@/core/chapters';
import { EmailCodeStep } from './EmailCode';
import { LeavingForFrontSite, SignupStepPage, takeSignupStep, type StepShown } from './FrontSiteStep';

type FieldKey = keyof SignUpInput;
const ORDER: FieldKey[] = ['firstName', 'lastName', 'email', 'password'];

/** Cloudflare: no passwords (Joey, 2026-11-18). A code to the address confirms it and signs the person in. */
const BY_CODE = BACKEND === 'cloudflare';

/** Each field's first problem, worded as the shared sign-up rules word it. */
function fieldErrors(input: SignUpInput): Partial<Record<FieldKey, string>> {
  const parsed = (BY_CODE ? signUpSchema.omit({ password: true }) : signUpSchema).safeParse(input);
  const out: Partial<Record<FieldKey, string>> = {};
  if (!parsed.success) for (const issue of parsed.error.issues) out[issue.path[0] as FieldKey] ??= issue.message;
  return out;
}

/**
 * Join the Collective: name, email and password (or Google or Facebook, once they're on). The live
 * site sends a confirmation email and the database makes the handle from the name (@josepheulo).
 * The preview has no real sign-up, so the same details make a demo profile in this browser instead.
 * Either way the guided setup comes next. Joining never grants Indie Film Lab access.
 */
export function JoinPage() {
  const { t } = useT('account');
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const signInAsJoined = useSession((s) => s.signInAsJoined);
  const afterWrite = useAfterWrite();
  const refreshSession = useRefreshSession();
  const [input, setInput] = useState<SignUpInput>({ firstName: '', lastName: '', email: '', password: '' });
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [step, setStep] = useState<StepShown | null>(null);
  // The Terms box (Legal policies module): unticked to start, required before joining by email, Google or Facebook.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState<string | undefined>();
  const formRef = useRef<HTMLFormElement>(null);
  // An invite link from Admin, Members, Onboarding (file 67): fill in the form from the person's sign-up card, once.
  const [params] = useSearchParams();
  // Back from finishing on the main site (finish_signup_first), Sign in sends them here without the link: the invite they
  // opened in this browser still fills in their name.
  const inviteToken = params.get('invite') ?? (params.get('email') && isModuleOn('finish_signup_first') ? rememberedInvite() : null);
  const { data: invite } = useQuery({
    queryKey: ['onboarding-invite', inviteToken], queryFn: () => onboardingInvitePreview(inviteToken!),
    enabled: isInviteToken(inviteToken) && isModuleOn('onboarding'), staleTime: Infinity,
  });
  // Sent here from Sign in (Joey, Nov 27): an address with no account comes with ?email= and the code it just proved (kept
  // in this tab's history only, never the address bar); Google or Facebook with no account comes with oauthNoAccount.
  const location = useLocation();
  const from = (location.state ?? {}) as { provenCode?: unknown; oauthNoAccount?: unknown };
  const fromSignIn = BY_CODE ? normalEmail(params.get('email')) : null;
  const [provenCode, setProvenCode] = useState<string | null>(
    fromSignIn && typeof from.provenCode === 'string' && /^\d{6}$/.test(from.provenCode) ? from.provenCode : null);
  useEffect(() => {
    if (fromSignIn) setInput((v) => ({ ...v, email: v.email || fromSignIn }));
  }, [fromSignIn]);
  useEffect(() => {
    // An invite this browser remembers for another address than the one just proved fills in nothing.
    if (!invite || (fromSignIn && !params.get('invite') && invite.email !== fromSignIn)) return;
    rememberInvite(inviteToken!);
    // finish_signup_first: their sign-up on the main site isn't complete, so it comes first; the link still works after.
    if (invite.finishSignup && !viewer.member) return leaveForFrontSite('finish');
    if (invite.awaitingApproval && !viewer.member) return setStep('waiting');
    setInput((v) => ({ ...v, firstName: v.firstName || invite.firstName, lastName: v.lastName || invite.lastName, email: v.email || invite.email }));
  }, [invite, inviteToken, fromSignIn, params, viewer.member]);

  if (invite?.finishSignup && !viewer.member && (!fromSignIn || params.get('invite') || invite.email === fromSignIn)) return <LeavingForFrontSite />;

  if (step) return <SignupStepPage shown={step} onSignIn={() => navigate('/sign-in')} />;

  if (sentTo && BY_CODE) {
    return (
      <EmailCodeStep email={sentTo} name={`${input.firstName} ${input.lastName}`.trim()} join onChangeEmail={() => setSentTo(null)}
        onSignedIn={async () => { await refreshSession(); await claimPendingReferral(buildViewer(null)); navigate('/welcome'); }} />
    );
  }

  if (sentTo) {
    return (
      <AuthLayout eyebrow={t('JoinPage.almostThere')} title={t('JoinPage.checkEmail')} intro={<Trans t={t} i18nKey="JoinPage.sentTo" values={{ email: sentTo }} components={{ b: <strong className="break-all text-text" /> }} />}>
        <p className="text-sm">{t('JoinPage.openIt')}</p>
        <p className="text-xs text-muted">{t('JoinPage.nothingThere')}</p>
        <ButtonLink to="/sign-in" variant="secondary" className="self-start">{t('JoinPage.goToSignIn')}</ButtonLink>
      </AuthLayout>
    );
  }

  if (viewer.member) {
    return (
      <AuthLayout eyebrow={t('SignInPage.yourAccount')} title={t('JoinPage.alreadyMember')} intro={BACKEND === 'mock' ? t('JoinPage.switchToVisitor') : undefined}>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/welcome">{t('AcceptInvitePage.setUpProfile')}</ButtonLink>
          <ButtonLink to="/me/edit" variant="secondary">{t('JoinPage.editProfile')}</ButtonLink>
        </div>
      </AuthLayout>
    );
  }

  const problems = fieldErrors(input);
  const shown = showErrors ? problems : {};
  const needsTerms = termsRequired();
  /** False (and points at the box) when the Terms still need ticking. */
  function termsOk(): boolean {
    if (!needsTerms || acceptedTerms) return true;
    setTermsError(t('legal:Consent.required'));
    requestAnimationFrame(() => document.getElementById('join-accept-terms')?.focus());
    return false;
  }
  const set = (key: FieldKey) => (e: React.ChangeEvent<HTMLInputElement>) => setInput((v) => ({ ...v, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    const termsFine = termsOk();
    if (Object.keys(problems).length) {
      setShowErrors(true);
      // Move to the first field that needs fixing.
      const first = ORDER.find((k) => problems[k]);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus());
      return;
    }
    if (!termsFine) return;
    setPending(true);
    // The code from Sign in still works for the same address: join with it, no second email.
    if (provenCode && fromSignIn && input.email.trim().toLowerCase() === fromSignIn) {
      if (needsTerms) rememberPendingAcceptance('join');
      const joined = await verifyEmailCode(fromSignIn, provenCode, `${input.firstName} ${input.lastName}`.trim(), true);
      setProvenCode(null);
      if (joined.ok && joined.value.frontSite) return setStep(takeSignupStep(joined.value.frontSite));
      if (joined.ok && !joined.value.noAccount) {
        setPending(false);
        await refreshSession();
        await claimPendingReferral(buildViewer(null));
        return navigate('/welcome');
      }
      // Expired or used up: carry on as any Join does, with a new code.
    }
    const result = await signUp({ ...input, acceptedTerms: needsTerms && acceptedTerms });
    if (result.ok) {
      setPending(false);
      // Recorded once they're signed in (after the email confirmation); the account's sign-up record carries it too.
      if (needsTerms) rememberPendingAcceptance('join');
      if (result.value.needsEmailConfirmation) return setSentTo(BY_CODE ? input.email.trim().toLowerCase() : input.email.trim());
      await refreshSession();
      await claimPendingReferral(buildViewer(null));
      return navigate('/welcome');
    }
    if (!isDemoAnswer(result.errors)) {
      setPending(false);
      return setErrors(result.errors);
    }
    // The preview: make the demo profile and start the guided setup.
    const demo = await createDemoAccount(input);
    setPending(false);
    if (!demo.ok) return setErrors(demo.errors);
    signInAsJoined(demo.value.id);
    if (needsTerms) await recordPolicyAcceptances(buildViewer(demo.value.id), acceptancesFor('join'));
    await claimPendingReferral(buildViewer(demo.value.id));
    await afterWrite();
    navigate('/welcome');
  }

  return (
    <AuthLayout
      eyebrow={t('JoinPage.eyebrow')}
      title={t('JoinPage.title')}
      intro={t('JoinPage.intro')}
      footer={<>{t('JoinPage.alreadyAsk')} <Link to="/sign-in" className="text-tungsten hover:underline">{t('SignInPage.title')}</Link></>}
    >
      {fromSignIn && !invite && <p role="status" className="text-sm text-tungsten">{t('JoinPage.noAccountYet', { email: fromSignIn })}</p>}
      {Boolean(from.oauthNoAccount) && <p role="status" className="text-sm text-tungsten">{t('JoinPage.noAccountOAuth')}</p>}
      {invite && <p role="status" className="text-sm text-tungsten">{t(BY_CODE ? 'JoinPage.inviteFilledCode' : 'JoinPage.inviteFilled', { name: invite.firstName })}</p>}
      {needsTerms && (
        <TermsConsent id="join-accept-terms" checked={acceptedTerms} error={termsError}
          onChange={(v) => { setAcceptedTerms(v); if (v) setTermsError(undefined); }} />
      )}
      {/* Google, Facebook or Apple here make a NEW account when they don't match one (Dec 12): an existing member whose
          provider uses another email should sign in first and connect it from Settings > Sign-in methods. */}
      {BY_CODE && !invite && <p className="text-sm text-muted"><Trans t={t} i18nKey="JoinPage.alreadyMemberConnect" components={{ a: <Link to="/sign-in" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>}
      <OAuthButtons join beforeStart={() => termsOk()} onStarted={(provider) => {
        // Only once Google or Facebook has really started, never for a "coming soon" button (Code check, Nov 20, Low 3).
        if (needsTerms) rememberPendingAcceptance(provider === 'google' ? 'join_google' : 'join_facebook');
      }} />
      <OrDivider />
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t('JoinPage.firstName')} name="firstName" autoComplete="given-name" value={input.firstName} onChange={set('firstName')} error={shown.firstName} />
          <TextField label={t('JoinPage.lastName')} name="lastName" autoComplete="family-name" value={input.lastName} onChange={set('lastName')} error={shown.lastName} />
        </div>
        <TextField label={t('SignInPage.email')} name="email" type="email" autoComplete="email" value={input.email} onChange={set('email')} error={shown.email}
          hint={BY_CODE ? t('JoinPage.emailHintCode') : t('JoinPage.emailHint')} />
        {!BY_CODE && (
          <div>
            <PasswordField label={t('ChoosePassword.password')} name="password" autoComplete="new-password" value={input.password} onChange={(password) => setInput((v) => ({ ...v, password }))} error={shown.password} showRules />
          </div>
        )}
        <p className="text-xs text-muted">{t('JoinPage.handleNote')}</p>
        <HumanCheck action="signup" />
        <ErrorList errors={errors} title={t('JoinPage.couldntCreate')} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          {BACKEND === 'mock' ? <MockBadge>{t('JoinPage.demoBadge')}</MockBadge> : <span />}
          <Button type="submit" disabled={pending}>{pending ? t('JoinPage.creating') : t('JoinPage.create')}</Button>
        </div>
      </form>
      {/* The newsletter is on by default (Joey 2026-11-16): say so before they join, whichever way they join. */}
      {isModuleOn('newsletter') && <p className="text-xs text-muted">{t('JoinPage.newsletterNote')}</p>}
    </AuthLayout>
  );
}

/** The ?email= from Sign in, if it looks like an address. */
function normalEmail(value: string | null): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/** If someone opened a referral link before joining, say who referred them (it grants nothing). On the live site
 * the database knows who is signed in; the preview passes the new demo member. */
async function claimPendingReferral(viewer: Viewer) {
  const token = pendingReferral();
  if (!token) return;
  await claimReferral(viewer, token).catch(() => undefined);
  forgetReferral();
}
