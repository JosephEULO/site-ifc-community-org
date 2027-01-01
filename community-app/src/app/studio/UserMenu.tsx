import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { signOut } from '@/core/api';
import { BACKEND } from '@/core/api/backend';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { joinedAccount, useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isRealSuperAdmin } from '@/core/permissions';
import { adminInProfileMenu } from '@/core/modules/registry';
import { Avatar, Icon, DropdownRoot } from '@/design-system';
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

/** Edit Profile's sections, by the heading each one jumps to (features/profiles/editor/ProfileEditorPage). */
const EDIT_SECTIONS = [
  { hash: 'roles-h', key: 'ProfileEditorPage.roles' },
  { hash: 'skills-h', key: 'ProfileSections.skills' },
  { hash: 'links-h', key: 'ProfileSections.names.links' },
  { hash: 'portfolio-h', key: 'ProfileSections.names.portfolio' },
] as const;

/**
 * My Profile, folding open to its choices (MENU-001; owner, Dec 23, 2026: "a sub menu of my profile, and when somebody
 * clicks on it, taps it, it drops down"): view it, edit it, or go straight to a section of Edit Profile. It opens in
 * place, not to the side, so it works the same on a phone.
 */
function MyProfileItems({ handle }: { handle: string }) {
  const { t } = useT(['studio', 'profiles']);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const sub = 'block rounded-lg py-2 pe-3 ps-4 text-[15px] text-text outline-none transition data-[highlighted]:bg-surface-2 data-[highlighted]:text-tungsten';
  const link = (to: string, label: string) => <Dropdown.Item key={to} asChild><Link to={to} className={sub}>{label}</Link></Dropdown.Item>;
  return (
    <>
      <Dropdown.Item className={`${item} w-full cursor-pointer`} aria-expanded={open} aria-controls={open ? listId : undefined}
        onSelect={(e) => { e.preventDefault(); setOpen((o) => !o); }}>
        <StudioIcon name="user" className={iconClass} />
        <span className="min-w-0 flex-1 break-words">{t('UserMenu.myProfile')}</span>
        <Icon name="chevron" className={`size-4 shrink-0 text-muted transition ${open ? 'rotate-180' : ''}`} />
      </Dropdown.Item>
      {open && (
        <Dropdown.Group id={listId} aria-label={t('UserMenu.myProfile')} className="mb-1 ms-[1.35rem] border-s border-line ps-3">
          {link(`/members/${handle}`, t('UserMenu.viewMyProfile'))}
          {link('/me/edit', t('UserMenu.editProfile'))}
          {EDIT_SECTIONS.map((x) => link(`/me/edit#${x.hash}`, t(`profiles:${x.key}`)))}
        </Dropdown.Group>
      )}
    </>
  );
}

/**
 * The Studio top bar's account button and menu (Joey's mockup, 2026-11-15): the member's picture and name at the top open
 * their profile, then (MENU-001, Dec 23, 2026) Member card and My Profile, which folds open, their projects, submissions, saved items and settings, then Log Out.
 * View as is for Super Admins only, and so is the preview's (demo backend) "Demo: view as" list of test accounts.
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
          className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-3 text-text shadow-2xl shadow-black/70"
        >
          {/* The picture and name open the member's profile. */}
          <Dropdown.Item asChild>
            <Link to={`/members/${me.handle}`} className="flex items-center gap-3 rounded-lg px-2 py-2 outline-none transition data-[highlighted]:bg-surface-2">
              <Avatar member={me} size="md" className="ring-2 ring-tungsten" />
              <span className="min-w-0 flex-1 truncate font-display text-xl leading-tight">{me.displayName}</span>
            </Link>
          </Dropdown.Item>
          <Dropdown.Separator className={separator} />
          {/* Member card (Joey, 2026-12-02): opens the member's card in the card app, while the member_card switch is on. */}
          {memberCardInMenu(viewer) && <MemberCardMenuItem handle={me.handle} className={item} iconClassName={iconClass} />}
          <MyProfileItems handle={me.handle} />
          <MenuLink to="/projects" icon={{ studio: 'folder' }}>{t('UserMenu.myProjects')}</MenuLink>
          <MenuLink to="/rough-cuts" icon={{ studio: 'clapper' }} extra={<span className="rounded-full bg-tungsten px-2.5 py-0.5 text-xs font-semibold text-ink">{t('UserMenu.roughCuts')}</span>}>{t('UserMenu.mySubmissions')}</MenuLink>
          <MenuLink to="/saved" icon={{ ds: 'saved' }}>{t('UserMenu.savedItems')}</MenuLink>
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

          {/* The preview's test accounts, for the Super Admin only like View as (owner, Dec 23, 2026: "SUPER ADMIN is the only user who gets the VIEW AS menu option"). */}
          {BACKEND === 'mock' && isRealSuperAdmin(viewer) && (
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
