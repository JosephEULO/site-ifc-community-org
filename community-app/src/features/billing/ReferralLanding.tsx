import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { referralClick, rememberReferral } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

/** /r/:token, a referral link. Counts the click, remembers the link for Join, and says who shared it. */
export function ReferralLanding() {
  const { token = '' } = useParams();
  const { viewer } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['referral-click', token], queryFn: () => referralClick(token), staleTime: Infinity, retry: false });
  useEffect(() => { if (data?.valid) rememberReferral(token); }, [data, token]);
  if (isLoading) return <Skeleton className="h-48" />;
  if (!data?.valid) {
    return <EmptyState page title="This link isn’t working any more" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>You can still join: it’s free.</EmptyState>;
  }
  return (
    <EmptyState page title={`${data.referrer} invited you to the Indie Film Collective`}
      action={viewer.member ? <ButtonLink to="/">Go to Home</ButtonLink> : <ButtonLink to="/join">Join free</ButtonLink>}>
      A community of filmmakers, actors and crew who make things together. Joining is free; paid tiers add more when you want them.
    </EmptyState>
  );
}
