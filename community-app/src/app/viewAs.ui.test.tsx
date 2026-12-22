/**
 * View as a member level (Joey, Nov 28: "as a Super Admin, to be able to view the site as a Free Member, Emerging Member,
 * Talent Member, and Studio Member", then "Yes, all five"), behind the view_as switch, which starts off.
 * On the demo backend, Studio layout.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { activeViewAs, stopViewAs } from '@/core/viewAs';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const LEVELS = ['Visitor (signed out)', 'Community', 'Collective+ Emerging', 'Collective+ Talent', 'Collective+ Creator', 'Studio',
  // SA-001: the roles, after the levels.
  'Moderator', 'Sponsor', 'Space Admin'];

async function openMenu() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
  const menu = await screen.findByRole('menu', undefined, W);
  return { user, menu };
}

const viewAsGroup = (menu: HTMLElement) => within(menu).queryByRole('group', { name: 'View as' });

/** Opens the View as box (Joey, Dec 3: one dropdown) and returns its group, with the levels showing. */
async function levels(user: ReturnType<typeof userEvent.setup>, menu: HTMLElement) {
  const group = viewAsGroup(menu)!;
  const box = within(group).getAllByRole('menuitem').find((el) => el.hasAttribute('aria-expanded'))!;
  if (box.getAttribute('aria-expanded') !== 'true') await user.click(box);
  await within(group).findAllByRole('menuitemradio', undefined, W);
  return group;
}

/** Links to /admin in the desktop sidebar. */
async function sidebarAdminLinks() {
  const sidebar = await screen.findByRole('complementary', { name: 'Site navigation' }, W);
  return within(sidebar).queryAllByRole('link').filter((a) => a.getAttribute('href') === '/admin');
}

beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
afterEach(() => { stopViewAs(); adminStore.setModule('view_as', false); });

describe('View as a member level', () => {
  it('has its own switch, which starts off, in the Staff & site group', () => {
    expect(COMMUNITY_MODULES.some((m) => m.id === 'view_as')).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has('view_as')).toBe(true);
    expect(GROUP_OF_MODULE.get('view_as')).toBe(GROUP_OF_MODULE.get('admin_in_profile_menu'));
  });

  it('switch off: the profile menu has no View as, even for a Super Admin', { timeout: 20000 }, async () => {
    renderAt('/', 'admin');
    const { menu } = await openMenu();
    expect(viewAsGroup(menu)).not.toBeInTheDocument();
    expect(within(menu).queryByRole('menuitemradio', { name: 'Collective+ Emerging' })).not.toBeInTheDocument();
  });

  it('switch on: a Super Admin finds one View as box, last in the profile menu, that opens Visitor and the five levels', { timeout: 20000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'admin');
    const { user, menu } = await openMenu();
    const box = within(viewAsGroup(menu)!).getByRole('menuitem', { name: /Choose a view/ });
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(within(viewAsGroup(menu)!).queryByRole('menuitemradio')).not.toBeInTheDocument();
    // Below Log out (the preview build adds its own demo tools after it).
    const items = within(menu).getAllByRole('menuitem');
    expect(items.indexOf(box)).toBeGreaterThan(items.findIndex((el) => /Log out|Sign out/.test(el.textContent ?? '')));
    const group = await levels(user, menu);
    expect(within(group).getAllByRole('menuitemradio').map((el) => el.textContent)).toEqual(LEVELS);
    expect(within(group).queryByRole('menuitem', { name: /Stop viewing as/ })).not.toBeInTheDocument();
  });

  it('picking Talent shows the gold bar, hides admin links, lasts across pages and a reload, and Exit brings it all back', { timeout: 30000 }, async () => {
    adminStore.setModule('view_as', true);
    const router = renderAt('/', 'admin');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
    expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument();

    const { user, menu } = await openMenu();
    await user.click(within(await levels(user, menu)).getByRole('menuitemradio', { name: 'Collective+ Talent' }));

    const bar = await screen.findByRole('region', { name: 'View as' }, W);
    expect(within(bar).getByRole('status')).toHaveTextContent(/Viewing as Collective\+ Talent/);
    expect(activeViewAs()).toBe('talent');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(0), W);

    // Another page: still viewing, still no Admin.
    await act(async () => { await router.navigate('/members'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/members'), W);
    expect(within(await screen.findByRole('region', { name: 'View as' }, W)).getByRole('status')).toHaveTextContent(/Viewing as Collective\+ Talent/);
    expect(await sidebarAdminLinks()).toHaveLength(0);

    // The menu says which level is picked and offers to stop.
    const second = await openMenu();
    const group = await levels(second.user, second.menu);
    expect(within(group).getByRole('menuitemradio', { name: 'Collective+ Talent' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('menuitem', { name: 'Stop viewing as Collective+ Talent' })).toBeInTheDocument();
    await second.user.keyboard('{Escape}');

    // A reload of the site (a fresh render) keeps it.
    cleanup();
    renderAt('/events', 'admin');
    const again = await screen.findByRole('region', { name: 'View as' }, W);
    expect(within(again).getByRole('status')).toHaveTextContent(/Viewing as Collective\+ Talent/);
    expect(await sidebarAdminLinks()).toHaveLength(0);

    // Exit is a real button, reached from the keyboard.
    const exit = within(again).getByRole('button', { name: 'Exit View as' });
    exit.focus();
    expect(exit).toHaveFocus();
    await userEvent.setup().keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument(), W);
    expect(activeViewAs()).toBeNull();
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
  });

  it('SA-001: picking Moderator, Sponsor or Space Admin shows the gold bar with the role, no Admin, and Exit brings it back', { timeout: 30000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'admin');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
    for (const [name, id] of [['Moderator', 'moderator'], ['Sponsor', 'sponsor'], ['Space Admin', 'space_admin']] as const) {
      const { user, menu } = await openMenu();
      await user.click(within(await levels(user, menu)).getByRole('menuitemradio', { name }));
      const bar = await screen.findByRole('region', { name: 'View as' }, W);
      expect(within(bar).getByRole('status')).toHaveTextContent(`Viewing as ${name}`);
      expect(activeViewAs()).toBe(id);
      await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(0), W);
      await userEvent.setup().click(within(bar).getByRole('button', { name: 'Exit View as' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument(), W);
      await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
    }
  });

  it('picking Visitor shows the site signed out, with the gold bar and Exit still there', { timeout: 30000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'admin');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
    const { user, menu } = await openMenu();
    await user.click(within(await levels(user, menu)).getByRole('menuitemradio', { name: 'Visitor (signed out)' }));

    const bar = await screen.findByRole('region', { name: 'View as' }, W);
    expect(within(bar).getByRole('status')).toHaveTextContent(/Viewing as Visitor \(signed out\)/);
    expect(activeViewAs()).toBe('visitor');
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(0), W);

    await user.click(within(bar).getByRole('button', { name: 'Exit View as' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument(), W);
    expect(activeViewAs()).toBeNull();
    await waitFor(async () => expect(await sidebarAdminLinks()).toHaveLength(1), W);
  });

  it('Stop viewing as in the menu ends it too', { timeout: 20000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'admin');
    const first = await openMenu();
    await first.user.click(within(await levels(first.user, first.menu)).getByRole('menuitemradio', { name: 'Community' }));
    expect(within(await screen.findByRole('region', { name: 'View as' }, W)).getByRole('status')).toHaveTextContent(/Viewing as Community/);
    const second = await openMenu();
    await second.user.click(within(await levels(second.user, second.menu)).getByRole('menuitem', { name: 'Stop viewing as Community' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument(), W);
    expect(activeViewAs()).toBeNull();
  });

  it('switch on: members and moderators never see it', { timeout: 20000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'member');
    let { menu } = await openMenu();
    expect(viewAsGroup(menu)).not.toBeInTheDocument();
    cleanup();
    renderAt('/', 'moderator');
    ({ menu } = await openMenu());
    expect(viewAsGroup(menu)).not.toBeInTheDocument();
  });

  it('ends when someone who isn’t a Super Admin is signed in, and when the switch goes off', { timeout: 20000 }, async () => {
    adminStore.setModule('view_as', true);
    renderAt('/', 'admin');
    const { user, menu } = await openMenu();
    await user.click(within(await levels(user, menu)).getByRole('menuitemradio', { name: 'Studio' }));
    await screen.findByRole('region', { name: 'View as' }, W);

    cleanup();
    renderAt('/', 'member');
    await waitFor(() => expect(activeViewAs()).toBeNull(), W);
    expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument();

    cleanup();
    renderAt('/', 'admin');
    const second = await openMenu();
    await second.user.click(within(await levels(second.user, second.menu)).getByRole('menuitemradio', { name: 'Collective+ Creator' }));
    await screen.findByRole('region', { name: 'View as' }, W);
    act(() => { adminStore.setModule('view_as', false); useSession.getState().bumpStore(); });
    await waitFor(() => expect(activeViewAs()).toBeNull(), W);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'View as' })).not.toBeInTheDocument(), W);
  });
});
