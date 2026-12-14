import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { referralClick, rememberReferral } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Avatar, ButtonLink, EmptyState, Skeleton } from '@/design-system';

/** The invite_page_welcome switch (it starts off): the inviter's photo and the warmer headline. */
export const invitePageWelcomeOn = () => isModuleOn('invite_page_welcome');

/**
 * The inviter's photo on the invite page (invite_page_welcome; owner, Dec 14, 2026), drawn exactly as their community
 * avatar: the design-system Avatar at "xl", as on their profile page, with the outline in their primary role's colour
 * while Role colors is on. Only drawn when there is a photo: with none, the page shows the warm headline on its own (owner's
^ * decision), never the initials. Avatar itself is hidden from screen readers, so the wrapper carries the name. The same gradient stops the app gives every member picture (supabaseApi still()).
 */
function InviterPhoto({ src, name, roleId }: { src: string; name: string; roleId?: string }) {
  return (
    <span data-testid="inviter-photo" role="img" aria-label={name} className="inline-flex">
      <Avatar member={{ displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src }, roles: roleId ? [{ roleId, rank: 1 }] : [] }}
        size="xl" liveAs={null} onlineDot={false} />
    </span>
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
      art={warm && data.referrerPhoto ? <InviterPhoto src={data.referrerPhoto} name={name} roleId={data.referrerRole} /> : undefined}
      action={viewer.member ? <ButtonLink to="/">{t('ReferralLanding.goHome')}</ButtonLink> : <ButtonLink to="/join">{t('ReferralLanding.joinFree')}</ButtonLink>}>
      {t('ReferralLanding.body')}
    </EmptyState>
  );
}
