/**
 * Audit M3: when the data service says a member's session has ended (core/api/sessionExpiry), send them to Sign in once.
 * Sign in shows why ("For your security, you were signed out..."). After that they can keep browsing as a visitor.
 */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useSessionExpiry } from '@/core/api/sessionExpiry';

export function SessionExpiredRedirect() {
  const pending = useSessionExpiry((s) => s.redirectPending);
  const redirected = useSessionExpiry((s) => s.redirected);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!pending) return;
    redirected();
    if (pathname !== '/sign-in') navigate('/sign-in', { state: { from: pathname } });
  }, [pending, pathname, navigate, redirected]);
  return null;
}
