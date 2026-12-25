import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { joinedAccount, useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Link } from 'react-router';
import { Avatar, Icon, DropdownRoot } from '@/design-system';
import { useT } from '@/core/i18n';
import { stopViewAs } from '@/core/viewAs';
import { ViewAsMenuItems } from './ViewAs';

/** DEMO ONLY: switch between test accounts to see what each role can access. */
export function AccountSwitcher() {
  const { t } = useT('app');
  const { viewer, account } = useViewer();
  const setAccount = useSession((s) => s.setAccount);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  const accounts = joinedMemberId ? [...demoAccounts, joinedAccount(joinedMemberId)] : demoAccounts;
  const queryClient = useQueryClient();

  return (
    <DropdownRoot>
      <Dropdown.Trigger className="flex items-center gap-2 border border-line bg-surface py-1 ps-1 pe-3 text-sm transition hover:border-tungsten/60">
        {viewer.member ? (
          <Avatar member={viewer.member} size="sm" />
        ) : (
          <span className="grid size-9 place-items-center rounded-full bg-surface-2 text-muted"><Icon name="users" className="size-4" /></span>
        )}
        <span className="hidden text-start sm:block">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-tungsten">{t('AccountSwitcher.viewingAs')}</span>
          <span className="block font-medium leading-tight">{account.label}</span>
        </span>
        <Icon name="chevron" className="size-4 text-muted" />
        <span className="sr-only">{t('AccountSwitcher.switch')}</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-72 overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface-2 p-2 shadow-2xl shadow-black/60">
          <Dropdown.Label className="px-3 pb-2 pt-1 text-xs text-muted">{t('AccountSwitcher.demoAccounts')}</Dropdown.Label>
          <Dropdown.RadioGroup
            value={account.id}
            onValueChange={(id) => {
              stopViewAs();
              queryClient.clear();
              setAccount(id);
            }}
          >
            {accounts.map((a) => (
              <Dropdown.RadioItem
                key={a.id}
                value={a.id}
                className="flex cursor-pointer flex-col rounded-[var(--radius-card)] px-3 py-2 outline-none data-[highlighted]:bg-surface data-[state=checked]:bg-tungsten-soft data-[state=checked]:text-tungsten"
              >
                <span className="text-sm font-medium">{a.label}</span>
                <span className="text-xs text-muted">{a.description}</span>
              </Dropdown.RadioItem>
            ))}
          </Dropdown.RadioGroup>
          <Dropdown.Separator className="my-2 h-px bg-line" />
          <Dropdown.Item asChild>
            <Link to="/settings" className="flex items-center gap-2 rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface">
              <Icon name="gear" className="size-4 text-tungsten" />{t('common:settings')}
            </Link>
          </Dropdown.Item>
          {viewer.member && (
            <Dropdown.Item asChild>
              <Link to="/welcome" className="flex items-center gap-2 rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface">{t('AccountSwitcher.profileSetup')}</Link>
            </Dropdown.Item>
          )}
          <Dropdown.Item asChild>
            <Link to="/sign-in" className="flex flex-col rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface">
              {t('AccountSwitcher.signInScreens')}
              <span className="text-xs text-muted">{t('AccountSwitcher.signInScreensHint')}</span>
            </Link>
          </Dropdown.Item>
          {/* View as: Super Admins only, while the view_as switch is on; one dropdown, last in the menu (Joey, Dec 3). */}
          <ViewAsMenuItems itemClassName="flex items-center gap-2 rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface" separatorClassName="my-2 h-px bg-line" />
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
}
