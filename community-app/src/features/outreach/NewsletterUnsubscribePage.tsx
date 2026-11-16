import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeNewsletter } from '@/core/outreach';
import { Button, ButtonLink, EmptyState } from '@/design-system';

/**
 * The unsubscribe link at the end of every newsletter. It asks first and acts only on the button (Code Checker M3):
 * email scanners that open links must not unsubscribe anyone. Mail apps' own one-click button posts to the scheduler
 * Worker instead. It only turns the newsletter off for that member.
 */
export function NewsletterUnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const go = useMutation({ mutationFn: () => unsubscribeNewsletter(token) });
  if (go.data === true) {
    return (
      <EmptyState page title="You’re unsubscribed" action={<ButtonLink to="/" variant="secondary">Back to the Collective</ButtonLink>}>
        You won’t get the community newsletter any more. You can turn it back on in Settings.
      </EmptyState>
    );
  }
  if (go.data === false || go.isError) {
    return (
      <EmptyState page title="That link didn’t work" action={<ButtonLink to="/settings#newsletter" variant="secondary">Open Settings</ButtonLink>}>
        It may be incomplete. Try the link from the email again, or turn the newsletter off in Settings.
      </EmptyState>
    );
  }
  return (
    <EmptyState page title="Unsubscribe from the newsletter?" action={<Button onClick={() => go.mutate()} disabled={go.isPending || !token}>{go.isPending ? 'Unsubscribing…' : 'Unsubscribe'}</Button>}>
      You’ll stop getting the Indie Film Collective newsletter. Nothing else changes.
    </EmptyState>
  );
}
