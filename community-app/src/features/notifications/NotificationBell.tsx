import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { BACKEND } from '@/core/api/backend';
import { getUnreadNotificationCount } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Icon } from '@/design-system';
import { useT } from '@/core/i18n';

/** The bell in the header: a link to your notifications, with how many are unread. Members only. */
export function NotificationBell() {
  const { viewer, account } = useViewer();
  const { t } = useT('notifications');
  const version = useSession((s) => s.storeVersion);
  const { data: unread = 0 } = useQuery({
    queryKey: ['notifications-count', account.id, version],
    queryFn: () => getUnreadNotificationCount(viewer),
    enabled: Boolean(viewer.member),
    // The live backend checks again every minute; the demo updates as you act.
    refetchInterval: BACKEND === 'supabase' ? 60_000 : false,
  });
  if (!viewer.member) return null;
  const label = unread ? t('NotificationBell.unread', { count: unread }) : t('NotificationBell.label');
  return (
    <Link to="/notifications" aria-label={label} title={label} className="relative inline-flex p-2 text-muted transition hover:text-tungsten">
      <Icon name="bell" className="size-5" />
      {unread > 0 && (
        <span aria-hidden className="absolute right-0.5 top-0.5 grid min-w-[1.1rem] place-items-center rounded-full bg-tungsten px-1 text-[10px] font-semibold leading-[1.1rem] text-ink">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
