import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { newsletterSignupConfig } from '@/core/outreach';
import { EmptyState, Skeleton } from '@/design-system';
import { NewsletterSignupBox } from './NewsletterSignupBox';

/** The public newsletter page (file 56): anyone can sign up with an email. Members manage theirs in Settings. */
export function NewsletterPage() {
  const { viewer } = useViewer();
  const { data: config, isLoading } = useQuery({ queryKey: ['newsletter-signup-config'], queryFn: newsletterSignupConfig, staleTime: 60_000 });
  if (isLoading) return <Skeleton className="h-48" />;
  if (!config?.available) {
    return <EmptyState page title="The newsletter isn’t open for sign-ups">Check back soon.</EmptyState>;
  }
  return (
    <section aria-labelledby="newsletter-title" className="mx-auto flex max-w-xl flex-col gap-5">
      <p className="label-caps text-tungsten">Indie Film Collective</p>
      <h1 id="newsletter-title" className="font-display text-4xl sm:text-5xl">The newsletter</h1>
      <p className="text-muted">News from the Collective now and then: what members are making, workshops, screenings and events. You don’t need an account.</p>
      {viewer.member ? (
        <p>As a member you can turn it on or off in <Link to="/settings#newsletter" className="text-tungsten hover:underline">Settings</Link>.</p>
      ) : (
        <NewsletterSignupBox />
      )}
    </section>
  );
}
