import type { ReactNode } from 'react';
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
import { navIcon } from '../navIcon';
import { useT } from '@/core/i18n';
import { adminStore } from '@/core/api/adminStore';
import { useLayoutStore } from '@/core/layout';
import { useNavHint } from '@/features/tour/NavHint';
import { groupedStudioMenu, STUDIO_LABELS, studioActiveId, studioMenuGroups, withoutTabs, type StudioMenuVariant } from './studioMenu';

function useCounts() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const signedIn = Boolean(viewer.member);
  const { data: messages = 0 } = useQuery({ queryKey: ['unread-messages', viewer.member?.id, version], queryFn: () => unreadMessageCount(viewer), enabled: signedIn, refetchInterval: 30_000 });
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
  const hint = useNavHint(module.id);
  const { t } = useT('studio');
  const label = t(`Nav.${module.id}`, { defaultValue: STUDIO_LABELS[module.id] ?? module.label });
  return (
    <Link
      to={module.path}
      {...hint.props}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'studio-nav-item relative flex h-10 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors duration-150',
        active ? 'bg-pick font-semibold text-on-pick shadow-[0_2px_12px_-4px_color-mix(in_srgb,var(--color-pick)_60%,transparent)]' : 'text-text/90 hover:bg-surface hover:text-text',
      )}
    >
      <span className="relative shrink-0">
        {module.id === 'notifications' ? <BellIcon className="size-6" /> : <Icon name={navIcon(module)} className="size-6 [stroke-width:1.45]" />}
        {dot && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[#e5484d]" />}
      </span>
      <span className="min-w-0 break-words leading-tight">{label}</span>
      {badge ? (
        <span className={clsx('ms-auto grid min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold leading-6', active ? 'bg-on-pick text-pick' : 'bg-tungsten text-ink')}>
          {badge}<span className="sr-only"> {badgeLabel ?? t('Sidebar.unread')}</span>
        </span>
      ) : dot ? <span className="sr-only">{t('Sidebar.new')}</span> : null}
      {hint.node}
    </Link>
  );
}

/** The Studio layout's side menu: logo, then the menu in Joey's order, in groups split by thin rules. */
/** `tabIds`: on a phone, the tab bar's pages, left out of More because they are already one tap away (pass all `modules`). */
export function StudioNav({ modules, activeId, label, onNavigate, variant = 'desktop', tabIds = [] }: { modules: FeatureModule[]; activeId: string | undefined; label?: string; onNavigate?: () => void; variant?: StudioMenuVariant; tabIds?: readonly string[] }) {
  const { viewer } = useViewer();
  const { t } = useT('studio');
  const counts = useCounts();
  useSession((s) => s.storeVersion); // follow the switches as they change
  const location = useLocation();
  const current = studioActiveId(activeId, location.pathname, location.search);
  const item = (m: FeatureModule) => (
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
  );
  if (adminStore.isModuleOn('grouped_menu')) {
    return <GroupedNav groups={withoutTabs(groupedStudioMenu(modules, Boolean(viewer.member), variant), tabIds)} current={current} label={label ?? t('Sidebar.main')} variant={variant} item={item} />;
  }
  const groups = withoutTabs(studioMenuGroups(modules, Boolean(viewer.member)), tabIds);
  return (
    <nav aria-label={label ?? t('Sidebar.main')} className="flex flex-col">
      {groups.map((g, i) => (
        <ul key={g.id} className={clsx('flex flex-col gap-0.5', i > 0 && 'mt-3 border-t border-line pt-3')}>
          {g.items.map(item)}
        </ul>
      ))}
    </nav>
  );
}

/**
 * The grouped menu (grouped_menu switch; Joey, 2026-11-28): headings that open and close, seven on computers and five
 * on phones (core/modules/groups.ts). The top group has no heading and is always open; the group holding the page
 * you're on stays open, so you never lose your place. What's open is remembered in this browser, per screen size.
 */
function GroupedNav({ groups, current, label, variant, item }: {
  groups: ReturnType<typeof groupedStudioMenu>; current: string | undefined; label: string; variant: StudioMenuVariant; item: (m: FeatureModule) => ReactNode;
}) {
  const { t } = useT('studio');
  const openGroups = useLayoutStore((s) => s.openGroups);
  const setGroupOpen = useLayoutStore((s) => s.setGroupOpen);
  return (
    <nav aria-label={label} className="flex flex-col gap-3">
      {groups.map((g) => {
        if (!g.label) return <ul key={g.id} className="flex flex-col gap-0.5">{g.items.map(item)}</ul>;
        const key = `studio-${variant}-${g.id}`;
        const holdsCurrent = g.items.some((m) => m.id === current);
        const open = holdsCurrent || (openGroups[key] ?? true);
        const listId = `studio-group-${variant}-${g.id}`;
        return (
          <div key={g.id} className="flex flex-col gap-0.5 border-t border-line pt-2">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              aria-disabled={holdsCurrent || undefined}
              onClick={() => { if (!holdsCurrent) setGroupOpen(key, !open); }}
              className="flex items-center justify-between gap-2 px-3 py-1 text-start text-[11px] font-semibold uppercase tracking-[0.12em] text-menu-heading transition-colors hover:text-text aria-disabled:cursor-default aria-disabled:hover:text-menu-heading"
            >
              <span className="min-w-0 break-words">{t(`Groups.${g.id}`, { defaultValue: g.label })}</span>
              <Icon name="chevron" className={clsx('size-3.5 shrink-0 transition-transform duration-150', open ? '' : '-rotate-90 rtl:rotate-90')} />
            </button>
            {open && <ul id={listId} className="flex flex-col gap-0.5">{g.items.map(item)}</ul>}
          </div>
        );
      })}
    </nav>
  );
}
