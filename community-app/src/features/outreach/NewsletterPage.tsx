import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { newsletterSignupConfig } from '@/core/outreach';
import { EmptyState, Skeleton } from '@/design-system';
import { NewsletterSignupBox } from './NewsletterSignupBox';
import { Trans, useT } from '@/core/i18n';

/** The public newsletter page (file 56): anyone can sign up with an email. Members manage theirs in Settings. */
export function NewsletterPage() {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const { data: config, isLoading } = useQuery({ queryKey: ['newsletter-signup-config'], queryFn: newsletterSignupConfig, staleTime: 60_000 });
  if (isLoading) return <Skeleton className="h-48" />;
  if (!config?.available) {
    return <EmptyState page title={t('NewsletterPage.closedTitle')}>{t('NewsletterPage.closedBody')}</EmptyState>;
  }
  return (
    <section aria-labelledby="newsletter-title" className="mx-auto flex max-w-xl flex-col gap-5">
      <p className="label-caps text-tungsten">{t('NewsletterPage.eyebrow')}</p>
      <h1 id="newsletter-title" className="font-display text-4xl sm:text-5xl">{t('NewsletterPage.title')}</h1>
      <p className="text-muted">{t('NewsletterPage.intro')}</p>
      {viewer.member ? (
        <p><Trans t={t} i18nKey="NewsletterPage.member" components={{ a: <Link to="/settings#newsletter" className="text-tungsten hover:underline" /> }} /></p>
      ) : (
        <NewsletterSignupBox />
      )}
    </section>
  );
}
