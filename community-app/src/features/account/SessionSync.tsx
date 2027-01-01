import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { IS_LIVE, getMySettings, getSessionViewer, onAccountSessionChange, signOut } from '@/core/api';
import { useLiveSession } from '@/core/auth/liveSession';
import { DEFAULT_SETTINGS, followAccount, useSettingsStore } from '@/core/settings/settingsStore';
import { useViewer } from '@/core/auth/useViewer';
import { adminInProfileMenu } from '@/core/modules/registry';
import { memberCardInMenu } from '@/features/memberCard/memberCard';
import { MemberCardMenuItem } from '@/features/memberCard/MemberCardMenuItem';
import { TourMenuItem } from '@/features/tour/TourMenuItem';
import { Avatar, Icon, DropdownRoot } from '@/design-system';
import { useAfterWrite } from '@/core/useAfterWrite';
import { useT } from '@/core/i18n';
import { clearPendingAcceptance, pendingAcceptance, recordPolicyAcceptances } from '@/core/legal';
import { stopViewAs } from '@/core/viewAs';
import { ViewAsMenuItems } from '@/app/ViewAs';

/** True while a pending Terms acceptance is being recorded. */
let recordingPending = false;

/**
 * On the live backend: loads who is signed in, and again whenever someone signs in or out (in this
 * tab or another), then refreshes every screen's data. When the person changes (signed out, or someone else
 * signed in), everything cached is dropped first, so one person's data never shows for the next.
 * The preview's demo switcher needs none of this.
 */
export function SessionSync() {
  const setViewer = useLiveSession((s) => s.setViewer);
  const queryClient = useQueryClient();
  const lastPerson = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!IS_LIVE) return;
    let cancelled = false;
    const refresh = async () => {
      const viewer = await getSessionViewer();
      if (cancelled) return;
      const person = viewer.member?.id ?? null;
      if (lastPerson.current !== undefined && lastPerson.current !== person) queryClient.clear();
      lastPerson.current = person;
      setViewer(viewer);
      // Your theme, accent colour, online dot and chat button follow you from device to device: copy the account's choices into this browser.
      if (viewer.member) {
        // Terms ticked on the Join page before the account existed (email confirmation, Google, Facebook): record it now.
        // It's cleared only once recorded, so a failed call tries again at the next sign-in.
        const pending = recordingPending ? null : pendingAcceptance();
        if (pending?.length) {
          recordingPending = true; // a second session load mustn't record it twice (Code check re-check, Low 6)
          void recordPolicyAcceptances(viewer, pending)
            .then((r) => { if (r.ok) clearPendingAcceptance(); })
            .finally(() => { recordingPending = false; });
        }
        // A read that failed answers the defaults themselves: this browser then keeps the choices it has.
        const saved = await getMySettings(viewer);
        if (saved !== DEFAULT_SETTINGS) useSettingsStore.getState().update(viewer.member.id, followAccount(saved));
      }
      await queryClient.invalidateQueries();
    };
    void refresh();
    const stop = onAccountSessionChange(() => void refresh());
    return () => { cancelled = true; stop(); };
  }, [setViewer, queryClient]);
  return null;
}

/**
 * After a change to your own profile (handle, setup steps): reload who you are and refresh the
 * screens. The preview re-reads its demo store; the live site asks Supabase again.
 */
export function useRefreshSession() {
  const setViewer = useLiveSession((s) => s.setViewer);
  const afterWrite = useAfterWrite();
  return async (keep?: (queryKey: readonly unknown[]) => boolean) => {
    // A failed reload of who you are mustn't turn a change that worked into an error: the screens still refresh.
    if (IS_LIVE) { try { setViewer(await getSessionViewer()); } catch { /* keep the viewer we have */ } }
    await afterWrite(keep);
  };
}

/** The live site's account menu: Sign in when signed out; your profile, Settings and Sign out when in. */
export function AccountMenu() {
  const { t } = useT('account');
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = viewer.member;
  if (!me) return <Link to="/sign-in" className="label-caps border border-line px-4 py-2.5 text-sm hover:border-tungsten hover:text-tungsten">{t('SignInPage.title')}</Link>;
  const item = 'flex items-center gap-2 rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface';
  return (
    <DropdownRoot>
      <Dropdown.Trigger className="flex items-center gap-2 border border-line bg-surface py-1 ps-1 pe-3 text-sm transition hover:border-tungsten/60">
        <Avatar member={me} size="sm" />
        <span className="hidden font-medium sm:block">{me.displayName}</span>
        <Icon name="chevron" className="size-4 text-muted" />
        <span className="sr-only">{t('AccountMenu.label')}</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface-2 p-2 shadow-2xl shadow-black/60">
          <Dropdown.Label className="px-3 pb-2 pt-1 text-xs text-muted"><bdi dir="ltr">@{me.handle}</bdi></Dropdown.Label>
          <Dropdown.Item asChild><Link to={`/members/${me.handle}`} className={item}>{t('AccountMenu.profile')}</Link></Dropdown.Item>
          {/* Member card (Joey, 2026-12-02): opens the member's card in the card app, while the member_card switch is on. */}
          {memberCardInMenu(viewer) && <MemberCardMenuItem handle={me.handle} className={item} iconClassName="size-4 shrink-0 text-tungsten" />}
          <Dropdown.Item asChild><Link to="/settings" className={item}><Icon name="gear" className="size-4 text-tungsten" />{t('common:settings')}</Link></Dropdown.Item>
          {/* The guided tour, any time (TOUR-002), while the guided_tour switch is on. */}
          <TourMenuItem className={`${item} w-full cursor-pointer`} iconClassName="size-4 text-tungsten" />
          {/* Super Admins only, while the admin_in_profile_menu switch is on (Joey, 2026-11-27). */}
          {adminInProfileMenu(viewer) && (
            <Dropdown.Item asChild><Link to="/admin" className={item}><Icon name="admin" className="size-4 text-tungsten" />{t('AccountMenu.superAdminPanel')}</Link></Dropdown.Item>
          )}
          <Dropdown.Separator className="my-2 h-px bg-line" />
          <Dropdown.Item className={item} onSelect={async () => { stopViewAs(); await signOut(); queryClient.clear(); navigate('/'); }}>{t('SignInPage.signOut')}</Dropdown.Item>
          {/* View as: Super Admins only, while the view_as switch is on; one dropdown, last, below Sign out (Joey, Dec 3). */}
          <ViewAsMenuItems itemClassName={item} separatorClassName="my-2 h-px bg-line" />
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
}
