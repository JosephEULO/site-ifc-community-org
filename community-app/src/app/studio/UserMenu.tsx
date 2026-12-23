import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { signOut } from '@/core/api';
import { BACKEND } from '@/core/api/backend';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { joinedAccount, useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { adminInProfileMenu } from '@/core/modules/registry';
import { rankedRoleLabels } from '@/core/taxonomy';
import { Avatar, Icon, TextArrow, DropdownRoot } from '@/design-system';
import { StudioIcon, type StudioIconName } from './messages/icons';
import { useT } from '@/core/i18n';
import { stopViewAs } from '@/core/viewAs';
import { ViewAsMenuItems } from '../ViewAs';
import { memberCardInMenu } from '@/features/memberCard/memberCard';
import { MemberCardMenuItem } from '@/features/memberCard/MemberCardMenuItem';
import { TourMenuItem } from '@/features/tour/TourMenuItem';

const item = 'flex items-center gap-4 rounded-lg px-3 py-2.5 text-[15px] text-text outline-none transition data-[highlighted]:bg-surface-2 data-[highlighted]:text-tungsten';
const iconClass = 'size-5 shrink-0 text-text';
const separator = 'mx-2 my-2 h-px bg-line';

type Glyph = { studio: StudioIconName } | { ds: 'saved' | 'gear' | 'bell' | 'help' | 'admin' };
const glyph = (g: Glyph) => ('studio' in g ? <StudioIcon name={g.studio} className={iconClass} /> : <Icon name={g.ds} className={iconClass} />);

function MenuLink({ to, icon, children, extra }: { to: string; icon: Glyph; children: ReactNode; extra?: ReactNode }) {
  return (
    <Dropdown.Item asChild>
      <Link to={to} className={item}>{glyph(icon)}<span className="min-w-0 flex-1 break-words">{children}</span>{extra}</Link>
    </Dropdown.Item>
  );
}

/**
 * The Studio top bar's account button and menu (Joey's mockup, 2026-11-15): a large gold-ringed picture with the member's
 * name and ranked roles, links to their profile, editor, projects, submissions, saved items and settings, then Log Out.
 * In the preview (demo backend) a last "Demo: view as" section switches between the test accounts.
 */
export function UserMenu() {
  const { viewer, account } = useViewer();
  const { t } = useT('studio');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setAccount = useSession((s) => s.setAccount);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  useSession((s) => s.storeVersion); // follow the Admin-in-profile-menu and Member card switches when the Super Admin flips them
  const me = viewer.member;
  if (!me) return null;
  const roles = rankedRoleLabels(me.roles ?? []).map((r) => r.label);
  const accounts = joinedMemberId ? [...demoAccounts, joinedAccount(joinedMemberId)] : demoAccounts;

  return (
    <DropdownRoot>
      <Dropdown.Trigger className="group flex items-center gap-2 rounded-xl border border-transparent py-1 ps-1 pe-2.5 text-sm transition hover:border-line data-[state=open]:border-tungsten">
        <Avatar member={me} size="sm" />
        <span className="hidden max-w-[10rem] truncate font-medium sm:block">{me.displayName}</span>
        <Icon name="chevron" className="size-4 text-muted transition group-data-[state=open]:rotate-180" />
        <span className="sr-only">{t('UserMenu.accountMenu')}</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="z-50 max-h-[calc(100dvh-5rem)] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-3 text-text shadow-2xl shadow-black/70"
        >
          <div className="flex items-center gap-4 px-2 pb-3 pt-2">
            <Avatar member={me} size="lg" className="ring-2 ring-tungsten" />
            <div className="min-w-0">
              <Dropdown.Label className="truncate font-display text-[1.7rem] leading-tight">{me.displayName}</Dropdown.Label>
              {roles.length > 0 && <p className="break-words text-sm text-muted">{roles.join(' • ')}</p>}
              <Dropdown.Item asChild>
                <Link to={`/members/${me.handle}`} className="mt-1 inline-flex items-center gap-1.5 rounded text-sm font-medium text-tungsten outline-none data-[highlighted]:underline">
                  {t('UserMenu.viewMyProfile')} <span aria-hidden><TextArrow /></span>
                </Link>
              </Dropdown.Item>
            </div>
          </div>
          <Dropdown.Separator className={separator} />
          <MenuLink to={`/members/${me.handle}`} icon={{ studio: 'user' }}>{t('UserMenu.myProfile')}</MenuLink>
          <MenuLink to="/me/edit" icon={{ studio: 'pencil' }}>{t('UserMenu.editProfile')}</MenuLink>
          <MenuLink to="/me/edit#roles-h" icon={{ studio: 'layers' }}>{t('UserMenu.rolesSkills')}</MenuLink>
          <MenuLink to="/projects" icon={{ studio: 'folder' }}>{t('UserMenu.myProjects')}</MenuLink>
          <MenuLink to="/rough-cuts" icon={{ studio: 'clapper' }} extra={<span className="rounded-full bg-tungsten px-2.5 py-0.5 text-xs font-semibold text-ink">{t('UserMenu.roughCuts')}</span>}>{t('UserMenu.mySubmissions')}</MenuLink>
          <MenuLink to="/saved" icon={{ ds: 'saved' }}>{t('UserMenu.savedItems')}</MenuLink>
          {/* Member card (Joey, 2026-12-02): opens the member's card in the card app, while the member_card switch is on. */}
          {memberCardInMenu(viewer) && <MemberCardMenuItem handle={me.handle} className={item} iconClassName={iconClass} />}
          {/* Super Admins only, while the admin_in_profile_menu switch is on (Joey, 2026-11-27); the main menu then leaves Admin out. */}
          {adminInProfileMenu(viewer) && (
            <>
              <Dropdown.Separator className={separator} />
              <MenuLink to="/admin" icon={{ ds: 'admin' }}>{t('UserMenu.superAdminPanel')}</MenuLink>
            </>
          )}
          <Dropdown.Separator className={separator} />
          <MenuLink to="/settings" icon={{ ds: 'gear' }}>{t('UserMenu.accountSettings')}</MenuLink>
          <MenuLink to="/settings#notifications" icon={{ ds: 'bell' }}>{t('UserMenu.notificationPrefs')}</MenuLink>
          {/* The guided tour, any time (TOUR-002), while the guided_tour switch is on. */}
          <TourMenuItem className={item} iconClassName={iconClass} />
          <MenuLink to="/help" icon={{ ds: 'help' }}>{t('UserMenu.help')}</MenuLink>
          <Dropdown.Separator className={separator} />
          <Dropdown.Item className={item} onSelect={async () => { stopViewAs(); await signOut(); queryClient.clear(); navigate('/'); }}>
            <StudioIcon name="logout" className={iconClass} />{t('UserMenu.logOut')}
          </Dropdown.Item>
          {/* View as: Super Admins only, while the view_as switch is on (Joey, 2026-11-28); one dropdown, last, below Log out (Joey, Dec 3). */}
          <ViewAsMenuItems itemClassName={item} separatorClassName={separator} />

          {BACKEND === 'mock' && (
            <>
              <Dropdown.Separator className={separator} />
              <Dropdown.Label className="px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-[0.16em] text-tungsten">{t('UserMenu.demoViewAs')}</Dropdown.Label>
              <p className="px-3 pb-2 text-xs text-muted">{t('UserMenu.testAccounts')}</p>
              <Dropdown.RadioGroup value={account.id} onValueChange={(id) => { stopViewAs(); queryClient.clear(); setAccount(id); }}>
                {accounts.map((a) => (
                  <Dropdown.RadioItem
                    key={a.id}
                    value={a.id}
                    className="flex cursor-pointer flex-col rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-surface-2 data-[state=checked]:bg-tungsten-soft data-[state=checked]:text-tungsten"
                  >
                    <span className="text-sm font-medium">{a.label}</span>
                    <span className="text-xs text-muted">{a.description}</span>
                  </Dropdown.RadioItem>
                ))}
              </Dropdown.RadioGroup>
              <Dropdown.Item asChild><Link to="/welcome" className={item}>{t('UserMenu.profileSetup')}</Link></Dropdown.Item>
              <Dropdown.Item asChild><Link to="/sign-in" className={item}>{t('UserMenu.signInScreens')}</Link></Dropdown.Item>
            </>
          )}
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
}
