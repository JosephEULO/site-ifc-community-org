import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { confirmNewsletterSignup } from '@/core/outreach';
import { Button, ButtonLink, EmptyState } from '@/design-system';

/**
 * The link in the confirm email (file 56). Like the unsubscribe page, it acts only on the button, so a mail scanner
 * opening the link can't sign anyone up.
 */
export function NewsletterConfirmPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const go = useMutation({ mutationFn: () => confirmNewsletterSignup(token) });
  if (go.data === true) {
    return (
      <EmptyState page title="You’re signed up" action={<ButtonLink to="/" variant="secondary">Visit the Collective</ButtonLink>}>
        The Indie Film Collective newsletter will come to this address now and then. Every one has a one-click unsubscribe link.
      </EmptyState>
    );
  }
  if (go.data === false || go.isError) {
    return (
      <EmptyState page title="That link didn’t work" action={<ButtonLink to="/newsletter" variant="secondary">Sign up again</ButtonLink>}>
        It may have run out (links work for 3 days) or already been used. Sign up again and use the newest email.
      </EmptyState>
    );
  }
  return (
    <EmptyState page title="Confirm your sign-up" action={<Button onClick={() => go.mutate()} disabled={go.isPending || !token}>{go.isPending ? 'Confirming…' : 'Confirm my sign-up'}</Button>}>
      You’ll get the Indie Film Collective newsletter now and then. You can unsubscribe in one click from any of them.
    </EmptyState>
  );
}
