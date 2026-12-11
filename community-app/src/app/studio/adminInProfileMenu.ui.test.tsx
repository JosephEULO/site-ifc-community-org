/**
 * The Super Admin panel in the profile menu (Joey, 2026-11-27: "What about moving the Super Admin Panel to my profile
 * menu"), behind the admin_in_profile_menu switch, which starts off. On the demo backend, Studio layout.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { menuModules, visibleModules } from '@/core/modules/registry';
import type { Viewer } from '@/core/types';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

async function openMenu() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
  const menu = await screen.findByRole('menu', undefined, W);
  return { user, menu };
}

/** Links to /admin in the desktop sidebar. */
async function sidebarAdminLinks() {
  const sidebar = await screen.findByRole('complementary', { name: 'Site navigation' }, W);
  return within(sidebar).queryAllByRole('link').filter((a) => a.getAttribute('href') === '/admin');
}

beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
afterEach(() => adminStore.setModule('admin_in_profile_menu', false));

describe('Super Admin panel in the profile menu', () => {
  it('starts off', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('admin_in_profile_menu')).toBe(true);
  });

  it('switch off: Admin stays in the main menu and the profile menu has no Super Admin Panel', { timeout: 20000 }, async () => {
    renderAt('/', 'admin');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
    const { menu } = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Super Admin Panel' })).not.toBeInTheDocument();
  });

  it('switch on: a Super Admin finds it in the profile menu, not the sidebar, and it opens Admin', { timeout: 20000 }, async () => {
    adminStore.setModule('admin_in_profile_menu', true);
    const router = renderAt('/', 'admin');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(0), W);
    const { user, menu } = await openMenu();
    const link = within(menu).getByRole('menuitem', { name: 'Super Admin Panel' });
    expect(link).toHaveAttribute('href', '/admin');
    await user.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'), W);
  });

  it('switch on: the phone More sheet leaves Admin out too', { timeout: 20000 }, async () => {
    adminStore.setModule('admin_in_profile_menu', true);
    renderAt('/', 'admin');
    const user = userEvent.setup();
    const tabs = await screen.findByRole('navigation', { name: 'Main tabs' }, W);
    await user.click(within(tabs).getByRole('button', { name: 'More' }));
    const sheet = await screen.findByRole('dialog', undefined, W);
    expect(within(sheet).queryAllByRole('link').filter((a) => a.getAttribute('href') === '/admin')).toHaveLength(0);
  });

  it('switch on: members never see it', { timeout: 20000 }, async () => {
    adminStore.setModule('admin_in_profile_menu', true);
    renderAt('/', 'member');
    const { menu } = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Super Admin Panel' })).not.toBeInTheDocument();
  });

  it('keeps Admin in the main menu where the header has no menu with the link, and never adds it for members', () => {
    adminStore.setModule('admin_in_profile_menu', true);
    const viewer = (platformRole: string): Viewer => ({ member: { id: 'm-x', handle: 'x', displayName: 'X', platformRole } as unknown as Viewer['member'], spaceIds: [], labApplication: 'not_applied' });
    const ids = (mods: { id: string }[]) => mods.map((m) => m.id);
    expect(ids(visibleModules(viewer('super_admin')))).toContain('admin');
    expect(ids(menuModules(viewer('super_admin')))).not.toContain('admin');
    expect(ids(menuModules(viewer('super_admin'), false))).toContain('admin');
    expect(ids(menuModules(viewer('member')))).not.toContain('admin');
  });
});
