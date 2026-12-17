/**
 * The welcome gate around every page (in the app shell, inside the chapter-site gate). While the Code of Conduct is on,
 * a signed-in member who hasn't agreed to its current version is sent to read it and agree before anything else
 * (/welcome/code-of-conduct, coming back to the page they asked for afterwards). A few pages stay open: the agreement,
 * the Code and the policies, sign-in pages, Settings and Help (pathSkipsConduct). Signed-out visitors and the switch
 * being off change nothing. While the answer is loading, a quiet placeholder shows instead of the page, so nothing of
 * the community is seen first.
 *
 * Then Required profile (profile_required): a member missing a photo, name and place, roles or bio is sent to /welcome
 * at the first missing step. The profile editor and /welcome stay open (pathSkipsProfile). The check reads the
 * signed-in member's own fields, so it needs no extra call.
 */
import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router';
import { modulesReady } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AGREE_PATH, conductOn, getConductStatus, pathSkipsConduct } from '@/core/conduct';
import { missingProfileSteps, pathSkipsProfile } from '@/core/profileRequired';
import { Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';

export const conductStatusKey = (memberId: string | null) => ['conduct-status', memberId] as const;

/** The path to come back to after agreeing: same-site only. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith(AGREE_PATH) ? raw : '/';
}

export function WelcomeGate({ children }: { children: React.ReactNode }) {
  const { t } = useT('conduct');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // re-reads the switches when they change
  const { pathname, search } = useLocation();
  const memberId = viewer.member?.id ?? null;
  const applies = Boolean(memberId) && modulesReady() && conductOn() && !pathSkipsConduct(pathname);
  const { data, isPending } = useQuery({ queryKey: conductStatusKey(memberId), queryFn: () => getConductStatus(viewer), enabled: applies });
  const missing = memberId && modulesReady() && !pathSkipsConduct(pathname) && !pathSkipsProfile(pathname) ? missingProfileSteps(viewer.member) : [];
  const toProfile = missing.length ? <Navigate to={`/welcome?step=${missing[0]}`} replace /> : null;
  if (!applies) return toProfile ?? <>{children}</>;
  if (isPending) {
    return (
      <div role="status" aria-label={t('Gate.checking')} className="flex flex-col gap-4">
        <Skeleton className="h-10 w-2/3 max-w-md" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (data && data.on && !data.agreed) {
    return <Navigate to={`${AGREE_PATH}?next=${encodeURIComponent(pathname + search)}`} replace />;
  }
  return toProfile ?? <>{children}</>;
}
