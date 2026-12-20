/**
 * The welcome gate around every page (in the app shell, inside the chapter-site gate). While the Code of Conduct is on,
 * a signed-in member who hasn't agreed to its current version sees the Kindness Code card as a pop-up over the page they
 * asked for (KindnessGate, KC-001), until they tick the box and agree; then that page shows, with no detour. A few pages
 * stay open: the agreement page, the Code and the policies, sign-in pages, Settings and Help (pathSkipsConduct).
 * Signed-out visitors and the switch being off change nothing (no request either). While the answer is loading, and
 * behind the pop-up, a quiet placeholder shows instead of the page, so nothing of the community is seen first.
 *
 * Then Required profile (profile_required): a member missing a photo, name and place, roles or bio is sent to /welcome
 * at the first missing step. The profile editor and /welcome stay open (pathSkipsProfile). The check reads the
 * signed-in member's own fields, so it needs no extra call.
 *
 * Admin routes (WELCOME-001, Dec 19, 2026; R-003, the Super Admin has full rights): /admin and its pages open for the
 * Super Admin, and /moderation for moderators and the Super Admin, without either gate. Every other page still sends
 * them to agree and to finish their profile. To undo: make adminRouteOpen return false.
 */
import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router';
import { KindnessGate } from '@/features/conduct/KindnessGate';
import { modulesReady } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AGREE_PATH, conductOn, currentConduct, getConductStatus, pathSkipsConduct } from '@/core/conduct';
import { canAccessAdmin, canModerate } from '@/core/permissions';
import { missingProfileSteps, pathSkipsProfile } from '@/core/profileRequired';
import type { Viewer } from '@/core/types';
import { Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';

/** The member's agreement status, per version of the Code (KC-002: switching Version 2 on asks again, not from cache). */
export const conductStatusKey = (memberId: string | null) => ['conduct-status', memberId, currentConduct().version] as const;

/** The path to come back to after agreeing: same-site only. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith(AGREE_PATH) ? raw : '/';
}

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** Admin pages the welcome gates leave open for those allowed to use them (see the note at the top). */
export function adminRouteOpen(viewer: Viewer, pathname: string): boolean {
  if (under(pathname, '/admin')) return canAccessAdmin(viewer);
  if (under(pathname, '/moderation')) return canModerate(viewer);
  return false;
}

export function WelcomeGate({ children }: { children: React.ReactNode }) {
  const { t } = useT('conduct');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // re-reads the switches when they change
  const { pathname } = useLocation();
  const memberId = viewer.member?.id ?? null;
  const open = pathSkipsConduct(pathname) || adminRouteOpen(viewer, pathname);
  const applies = Boolean(memberId) && modulesReady() && conductOn() && !open;
  const { data, isPending } = useQuery({ queryKey: conductStatusKey(memberId), queryFn: () => getConductStatus(viewer), enabled: applies });
  const missing = memberId && modulesReady() && !open && !pathSkipsProfile(pathname) ? missingProfileSteps(viewer.member) : [];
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
  // previousVersion set: they agreed to an older version, so the card says the Code was updated (KC-002).
  if (data && data.on && !data.agreed) return <KindnessGate updated={Boolean(data.previousVersion)} />;
  return toProfile ?? <>{children}</>;
}
