import { useEffect } from 'react';
import { syncAnalytics, syncWebAnalytics } from '@/core/services';
import { useViewer } from '@/core/auth/useViewer';
import { useServiceConfig } from './useServiceConfig';

/** Starts or stops PostHog and Cloudflare Web Analytics as their module switches say; tells PostHog who is signed in (by profile id only). */
export function ServiceSync() {
  const config = useServiceConfig();
  const { viewer } = useViewer();
  const memberId = viewer.member && !viewer.member.isAi ? viewer.member.id : null;
  useEffect(() => { void syncAnalytics(config, memberId).catch(() => { /* analytics never breaks the site */ }); }, [config, memberId]);
  useEffect(() => { try { syncWebAnalytics(config); } catch { /* never breaks the site */ } }, [config]);
  return null;
}
