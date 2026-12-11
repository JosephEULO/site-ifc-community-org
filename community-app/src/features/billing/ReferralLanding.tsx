import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { referralClick, rememberReferral } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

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
  return (
    <EmptyState page title={t('ReferralLanding.invited', { name: data.referrer })}
      action={viewer.member ? <ButtonLink to="/">{t('ReferralLanding.goHome')}</ButtonLink> : <ButtonLink to="/join">{t('ReferralLanding.joinFree')}</ButtonLink>}>
      {t('ReferralLanding.body')}
    </EmptyState>
  );
}
