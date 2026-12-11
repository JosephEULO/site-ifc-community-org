import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useLastPage } from './reportBug';

/** Remembers the page a member is on, so Report a Bug can say where the problem was. Renders nothing. */
export function LastPageTracker() {
  const { pathname } = useLocation();
  const remember = useLastPage((s) => s.remember);
  useEffect(() => {
    if (pathname !== '/report-bug') remember(pathname);
  }, [pathname, remember]);
  return null;
}
