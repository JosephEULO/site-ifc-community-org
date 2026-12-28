import { currentChapterSlug, leaveForFrontSite, signupUrl, type FrontSiteSignup } from '@/core/chapters';
import { rememberedInvite } from '@/core/onboardingSignups';
import { ButtonAnchor, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import { AuthLayout } from './AuthParts';

/**
 * Someone the data service says belongs at the main site (owner, Dec 25, 2026): 'open', no membership and no invite, so
 * they start its sign-up; 'finish', invited, but their sign-up there isn't complete. They go at once. The one exception
 * stays here with a choice (false): someone who opened an invite link in this browser and then signed in with another
 * address, who would otherwise start over by mistake.
 */
export function goToFrontSite(what: FrontSiteSignup): boolean {
  if (what === 'open' && rememberedInvite()) return false;
  leaveForFrontSite(what);
  return true;
}

/** Offers the main site and never leaves by itself: a passkey no account has, or the exception above. */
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
