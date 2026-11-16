import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link, useLocation } from 'react-router';
import { unreadMessageCount } from '@/core/collab';
import { getUnreadNotificationCount } from '@/core/api';
import { connectionsOn, pendingConnectionCount } from '@/core/connections';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import type { FeatureModule } from '@/core/modules/registry';
import { Icon } from '@/design-system';
import { useT } from '@/core/i18n';
import { STUDIO_LABELS, studioActiveId, studioMenuGroups } from './studioMenu';

function useCounts() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const { data: messages = 0 } = useQuery({ queryKey: ['studio-unread-messages', account.id, version], queryFn: () => unreadMessageCount(viewer), enabled: signedIn, refetchInterval: 30_000 });
  const { data: notifications = 0 } = useQuery({ queryKey: ['notifications-count', account.id, version], queryFn: () => getUnreadNotificationCount(viewer), enabled: signedIn, refetchInterval: 30_000 });
  // Connection requests waiting for you (Builder 2, 2026-11-16).
  const { data: connections = 0 } = useQuery({ queryKey: ['connections-pending', account.id, version], queryFn: () => pendingConnectionCount(viewer), enabled: signedIn && connectionsOn(), refetchInterval: 30_000 });
  return { messages, notifications, connections: connectionsOn() ? connections : 0 };
}

/** The bell drawn inline (the shared icon set has no bell outline at menu size). */
function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

function StudioItem({ module, active, badge, badgeLabel, dot, onNavigate }: { module: FeatureModule; active: boolean; badge?: number; badgeLabel?: string; dot?: boolean; onNavigate?: () => void }) {
  const { t } = useT('studio');
  const label = t(`Nav.${module.id}`, { defaultValue: STUDIO_LABELS[module.id] ?? module.label });
  return (
    <Link
      to={module.path}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'studio-nav-item relative flex h-10 items-center gap-3.5 rounded-lg px-3.5 text-[15px] transition-colors duration-150',
        active ? 'bg-gradient-to-b from-[#e8b94f] to-[#c9952f] font-semibold text-ink shadow-[0_2px_12px_-4px_rgba(224,174,69,0.6)]' : 'text-text/90 hover:bg-surface hover:text-text',
      )}
    >
      <span className="relative shrink-0">
        {module.id === 'notifications' ? <BellIcon className="size-6" /> : <Icon name={module.icon} className="size-6 [stroke-width:1.45]" />}
        {dot && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[#e5484d]" />}
      </span>
      <span className="min-w-0 break-words leading-tight">{label}</span>
      {badge ? (
        <span className={clsx('ms-auto grid min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold leading-6', active ? 'bg-ink text-tungsten' : 'bg-tungsten text-ink')}>
          {badge}<span className="sr-only"> {badgeLabel ?? t('Sidebar.unread')}</span>
        </span>
      ) : dot ? <span className="sr-only">{t('Sidebar.new')}</span> : null}
    </Link>
  );
}

/** The Studio layout's side menu: logo, then the menu in Joey's order, in groups split by thin rules. */
export function StudioNav({ modules, activeId, label, onNavigate }: { modules: FeatureModule[]; activeId: string | undefined; label?: string; onNavigate?: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studio');
  const counts = useCounts();
  const groups = studioMenuGroups(modules, Boolean(viewer.member));
  const location = useLocation();
  const current = studioActiveId(activeId, location.pathname, location.search);
  return (
    <nav aria-label={label ?? t('Sidebar.main')} className="flex flex-col">
      {groups.map((g, i) => (
        <ul key={g.id} className={clsx('flex flex-col gap-0.5', i > 0 && 'mt-3 border-t border-line pt-3')}>
          {g.items.map((m) => (
            <li key={m.id}>
              <StudioItem
                module={m}
                active={m.id === current}
                badge={m.id === 'messages' ? counts.messages : m.id === 'connections' ? counts.connections : undefined}
                badgeLabel={m.id === 'connections' ? t('Sidebar.requestsWaiting', { count: counts.connections }) : undefined}
                dot={m.id === 'notifications' && counts.notifications > 0}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}
