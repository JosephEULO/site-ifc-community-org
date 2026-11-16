import { useLocation } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { NewsletterSignupBox } from './NewsletterSignupBox';

/**
 * The bottom of every page for people who aren't signed in: the newsletter sign-up box (file 56). Members already get
 * the newsletter, so they don't see it. Nothing shows while visitors' sign-up is closed, or on the newsletter pages,
 * which have their own box.
 */
export function SiteFooter() {
  const { viewer } = useViewer();
  const { pathname } = useLocation();
  if (viewer.member || pathname.startsWith('/newsletter')) return null;
  return (
    <footer aria-label="Newsletter" className="mt-16 border-t border-line pt-8">
      <div className="max-w-xl">
        <NewsletterSignupBox compact />
      </div>
    </footer>
  );
}
