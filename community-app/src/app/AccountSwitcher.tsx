import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { joinedAccount, useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Link } from 'react-router';
import { Avatar, Icon } from '@/design-system';

/** DEMO ONLY: switch between test accounts to see what each role can access. */
export function AccountSwitcher() {
  const { viewer, account } = useViewer();
  const setAccount = useSession((s) => s.setAccount);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  const accounts = joinedMemberId ? [...demoAccounts, joinedAccount(joinedMemberId)] : demoAccounts;
  const queryClient = useQueryClient();

  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="flex items-center gap-2 border border-line bg-surface py-1 pl-1 pr-3 text-sm transition hover:border-tungsten/60">
        {viewer.member ? (
          <Avatar member={viewer.member} size="sm" />
        ) : (
          <span className="grid size-9 place-items-center rounded-full bg-surface-2 text-muted"><Icon name="users" className="size-4" /></span>
        )}
        <span className="hidden text-left sm:block">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-tungsten">Viewing as</span>
          <span className="block font-medium leading-tight">{account.label}</span>
        </span>
        <Icon name="chevron" className="size-4 text-muted" />
        <span className="sr-only">Switch demo account</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} className="z-50 w-72 rounded-[var(--radius-card)] border border-line bg-surface-2 p-2 shadow-2xl shadow-black/60">
          <Dropdown.Label className="px-3 pb-2 pt-1 text-xs text-muted">Demo accounts (not real sign-in)</Dropdown.Label>
          <Dropdown.RadioGroup
            value={account.id}
            onValueChange={(id) => {
              setAccount(id);
              queryClient.invalidateQueries();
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
              <Icon name="gear" className="size-4 text-tungsten" />Settings
            </Link>
          </Dropdown.Item>
          {viewer.member && (
            <Dropdown.Item asChild>
              <Link to="/welcome" className="flex items-center gap-2 rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface">Profile setup</Link>
            </Dropdown.Item>
          )}
          <Dropdown.Item asChild>
            <Link to="/sign-in" className="flex flex-col rounded-[var(--radius-card)] px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface">
              Sign-in screens
              <span className="text-xs text-muted">How the live site's sign-in looks</span>
            </Link>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
