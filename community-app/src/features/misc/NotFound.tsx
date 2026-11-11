import { ButtonLink, EmptyState } from '@/design-system';

export function NotFound() {
  return (
    <EmptyState page title="That scene was cut" action={<ButtonLink to="/">Back to the feed</ButtonLink>}>
      We couldn't find the page you were looking for.
    </EmptyState>
  );
}
