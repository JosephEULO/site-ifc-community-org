import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeNewsletter } from '@/core/outreach';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

/** The one-click link at the end of every newsletter: it turns the newsletter off for that member, nothing else. */
export function NewsletterUnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { data, isLoading } = useQuery({ queryKey: ['newsletter-unsubscribe', token], queryFn: () => unsubscribeNewsletter(token), staleTime: Infinity });
  if (isLoading) return <><h1 className="sr-only">Unsubscribing</h1><Skeleton className="h-40" /></>;
  return data ? (
    <EmptyState page title="You’re unsubscribed" action={<ButtonLink to="/" variant="secondary">Back to the Collective</ButtonLink>}>
      You won’t get the community newsletter any more. You can turn it back on in Settings.
    </EmptyState>
  ) : (
    <EmptyState page title="That link didn’t work" action={<ButtonLink to="/settings#newsletter" variant="secondary">Open Settings</ButtonLink>}>
      It may be incomplete. Try the link from the email again, or turn the newsletter off in Settings.
    </EmptyState>
  );
}
