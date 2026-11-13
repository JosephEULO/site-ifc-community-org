import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeGuideEmails } from '@/core/guide';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

/** The one-click unsubscribe link at the end of every guide email: it turns off "Let the guide email me", nothing else. */
export function UnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { data, isLoading } = useQuery({ queryKey: ['guide-unsubscribe', token], queryFn: () => unsubscribeGuideEmails(token), staleTime: Infinity });
  if (isLoading) return <><h1 className="sr-only">Unsubscribing</h1><Skeleton className="h-40" /></>;
  return data ? (
    <EmptyState page title="You’re unsubscribed" action={<ButtonLink to="/settings#community-guide" variant="secondary">Community guide settings</ButtonLink>}>
      You won’t get any more emails from the community guide. You can turn them back on in Settings, Community guide.
    </EmptyState>
  ) : (
    <EmptyState page title="That link didn’t work" action={<ButtonLink to="/settings#community-guide" variant="secondary">Community guide settings</ButtonLink>}>
      It may be incomplete. You can turn guide emails off in Settings, Community guide.
    </EmptyState>
  );
}
