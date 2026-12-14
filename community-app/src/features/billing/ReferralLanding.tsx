import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { referralClick, rememberReferral } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

/** The invite_page_welcome switch (it starts off): the inviter's photo and the warmer headline. */
export const invitePageWelcomeOn = () => isModuleOn('invite_page_welcome');

/**
 * The inviter's photo on the invite page (invite_page_welcome; owner, Dec 14, 2026): round, about 96px, with the brand
 * gold ring. With no photo (or one that fails to load) nothing is drawn: the warm headline shows on its own.
 */
function InviterPhoto({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img src={src} alt={name} width={96} height={96} decoding="async" data-testid="inviter-photo" onError={() => setFailed(true)}
      className="size-24 rounded-full object-cover ring-2 ring-gold" />
  );
}

/** /r/:token, a referral link. Counts the click, remembers the link for Join, and says who shared it. */
export function ReferralLanding() {
  const { t } = useT('billing');
  const { token = '' } = useParams();
  const { viewer } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['referral-click', token], queryFn: () => referralClick(token), staleTime: Infinity, retry: false });
  useEffect(() => { if (data?.valid) rememberReferral(token); }, [data, token]);
  if (isLoading) return <Skeleton className="h-48" />;
  if (!data?.valid) {
    return <EmptyState page title={t('ReferralLanding.brokenTitle')} action={<ButtonLink to="/join">{t('ReferralLanding.join')}</ButtonLink>}>{t('ReferralLanding.brokenBody')}</EmptyState>;
  }
  // The data service sends a photo only while the switch is on, so a photo also means the warm page.
  const warm = invitePageWelcomeOn() || Boolean(data.referrerPhoto);
  const name = data.referrer ?? '';
  return (
    <EmptyState page title={t(warm ? 'ReferralLanding.invitedWarm' : 'ReferralLanding.invited', { name })}
      art={warm && data.referrerPhoto ? <InviterPhoto src={data.referrerPhoto} name={name} /> : undefined}
      action={viewer.member ? <ButtonLink to="/">{t('ReferralLanding.goHome')}</ButtonLink> : <ButtonLink to="/join">{t('ReferralLanding.joinFree')}</ButtonLink>}>
      {t('ReferralLanding.body')}
    </EmptyState>
  );
}
