/**
 * Grouped menu (Joey, 2026-11-28: option B on computers, option A on phones), behind the grouped_menu switch, which starts
 * off. On the demo backend, Studio layout.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { GROUP_SWITCH_IDS, groupSwitchId } from '@/core/modules/groups';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const sidebar = () => screen.findByRole('complementary', { name: 'Site navigation' }, W);

beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
afterEach(() => {
  adminStore.setModule('grouped_menu', false);
  for (const id of GROUP_SWITCH_IDS) adminStore.setModule(id, true);
});

describe('Grouped menu', () => {
  it('switch off: the sidebar has no group headings', { timeout: 20000 }, async () => {
    renderAt('/', 'admin');
    const side = await sidebar();
    await waitFor(() => expect(within(side).getByRole('link', { name: /Projects/ })).toBeInTheDocument(), W);
    expect(within(side).queryByRole('button', { name: /Showcase/ })).not.toBeInTheDocument();
  });

  it('switch on: seven headings on computers that fold, and a group switched off leaves the menu', { timeout: 20000 }, async () => {
    adminStore.setModule('grouped_menu', true);
    renderAt('/', 'admin');
    const side = await sidebar();
    for (const name of ['People', 'Meetups', 'Gigs', 'Showcase', 'Level-Up', 'You', 'Staff']) {
      expect(await within(side).findByRole('button', { name }, W)).toHaveAttribute('aria-expanded', 'true');
      // Joey, Nov 30: "The section headings get the gold color" (the brand gold token, dark and light).
      expect(within(side).getByRole('button', { name })).toHaveClass('text-menu-heading');
    }
    const user = userEvent.setup();
    await user.click(within(side).getByRole('button', { name: 'Showcase' }));
    expect(within(side).getByRole('button', { name: 'Showcase' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(side).queryByRole('link', { name: /Screening Room/ })).not.toBeInTheDocument();
    adminStore.setModule(groupSwitchId('work'), false);
    useSession.getState().bumpStore();
    await waitFor(() => expect(within(side).queryByRole('link', { name: /Projects/ })).not.toBeInTheDocument(), W);
    expect(adminStore.isModuleSwitchOn('projects')).toBe(true);
  });

  it('switch on: Admin, Modules shows the groups, each with a switch for the whole group', { timeout: 20000 }, async () => {
    adminStore.setModule('grouped_menu', true);
    renderAt('/admin?tab=modules', 'admin');
    const people = await screen.findByRole('region', { name: 'People' }, { timeout: 10000 });
    const whole = within(people).getByRole('switch', { name: 'People: whole group' });
    expect(whole).toHaveAttribute('aria-checked', 'true');
    const user = userEvent.setup();
    await user.click(within(people).getByRole('button', { expanded: false }));
    expect(within(people).getByRole('switch', { name: 'Member directory' })).toBeEnabled();
    await user.click(whole);
    await waitFor(() => expect(within(people).getByRole('switch', { name: 'Member directory' })).toBeDisabled(), W);
    expect(adminStore.isModuleSwitchOn('members')).toBe(true);
  });
});
