import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { newsletterSignupConfig } from '@/core/outreach';
import { useViewer } from '@/core/auth/useViewer';
import { NewsletterSignupBox } from './NewsletterSignupBox';
import { useT } from '@/core/i18n';

/**
 * The bottom of every page for people who aren't signed in: the newsletter sign-up box (file 56). Members already get
 * the newsletter, so they don't see it. Nothing shows while visitors' sign-up is closed, or on the newsletter pages,
 * which have their own box.
 */
export function SiteFooter() {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const { pathname } = useLocation();
  const hidden = Boolean(viewer.member) || pathname.startsWith('/newsletter');
  const { data: config } = useQuery({ queryKey: ['newsletter-signup-config'], queryFn: newsletterSignupConfig, staleTime: 60_000, enabled: !hidden });
  // No empty footer (and no "Newsletter" landmark) while sign-up is closed.
  if (hidden || !config?.available) return null;
  return (
    <footer aria-label={t('SiteFooter.label')} className="mt-16 border-t border-line pt-8">
      <div className="max-w-xl">
        <NewsletterSignupBox compact />
      </div>
    </footer>
  );
}
