import { currentChapterSlug, leaveForFrontSite, signupUrl, type SignupStep } from '@/core/chapters';
import { rememberedInvite } from '@/core/onboardingSignups';
import { ButtonAnchor, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import { AuthLayout } from './AuthParts';

/** What is on screen after the data service said something comes before signing in or joining. */
export type StepShown = 'leaving' | 'offer' | 'waiting';

/**
 * What comes first for this person, from the data service (owner, Dec 25, 2026): 'open', no membership and no invite, so
 * they start the main site's sign-up; 'finish', invited, but their sign-up there isn't complete. They go at once. 'ask'
 * (Apple's Hide My Email) only offers it, and so does 'open' for someone who opened an invite link in this browser and then
 * signed in with another address, who would otherwise start over by mistake. 'wait': all done, and the Super Admin's OK is
 * still to come. Answers what to show (SignupStepPage).
 */
export function takeSignupStep(what: SignupStep): StepShown {
  if (what === 'wait') return 'waiting';
  if (what === 'ask' || (what === 'open' && rememberedInvite())) return 'offer';
  leaveForFrontSite(what);
  return 'leaving';
}

export function SignupStepPage({ shown, onSignIn }: { shown: StepShown; onSignIn: () => void }) {
  return shown === 'leaving' ? <LeavingForFrontSite /> : shown === 'offer' ? <FrontSiteStep onSignIn={onSignIn} /> : <AwaitingApproval onSignIn={onSignIn} />;
}

/** Someone whose sign-up is complete and waits for the Super Admin's OK (switch approve_after_signup). */
function AwaitingApproval({ onSignIn }: { onSignIn: () => void }) {
  const { t } = useT('account');
  return (
    <AuthLayout eyebrow={t('JoinPage.almostThere')} title={t('AwaitingApproval.title')}>
      <p role="status">{t('AwaitingApproval.intro')}</p>
      <p className="text-sm text-muted">{t('AwaitingApproval.already')}</p>
      <button type="button" onClick={onSignIn} className="self-start text-sm text-tungsten">{t('AwaitingApproval.back')}</button>
    </AuthLayout>
  );
}

/** Offers the main site and never leaves by itself: a passkey no account has, or the cases above. */
export function FrontSiteStep({ onSignIn }: { onSignIn: () => void }) {
  const { t } = useT('account');
  return (
    <AuthLayout eyebrow={t('JoinPage.eyebrow')} title={t('FrontSiteStep.title')}>
      <p role="status">{t('FrontSiteStep.offer')}</p>
      <ButtonAnchor href={signupUrl('open', currentChapterSlug())} className="self-start">{t('FrontSiteStep.request')}</ButtonAnchor>
      <p className="text-sm text-muted">{t('FrontSiteStep.already')}</p>
      <button type="button" onClick={onSignIn} className="self-start text-sm text-tungsten">{t('FrontSiteStep.another')}</button>
    </AuthLayout>
  );
}

/** What shows for the moment the main site takes to open. */
export function LeavingForFrontSite() {
  const { t } = useT('account');
  return <AuthLayout eyebrow={t('JoinPage.eyebrow')} title={t('FrontSiteStep.opening')}><div role="status" aria-label={t('FrontSiteStep.opening')}><Skeleton className="h-12" /></div></AuthLayout>;
}
