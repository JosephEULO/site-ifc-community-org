/**
 * MOBILE-TABBAR-001 and SIDEMENU-001 (Tony, Dec 29, 2026): the phone tab bar is Home, Lounge, Discover, Me. Me
 * goes to your own profile (Sign in when signed out). The More tab on the right edge, or the logo, slides out your own
 * pages and the full menu.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

describe('phone tab bar, Me and the side menu', () => {
  it('member: the four tabs; Me goes to your own profile', { timeout: 20000 }, async () => {
    const router = renderAt('/', 'member');
    const user = userEvent.setup();
    const tabs = await screen.findByRole('navigation', { name: 'Main tabs' }, W);
    expect(within(tabs).getAllByRole('link').map((el) => el.textContent?.trim())).toEqual(['Home', 'Lounge', 'Discover', 'Me']);
    await user.click(within(tabs).getByRole('link', { name: 'Me' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/members\/[^/]+$/), W);
    expect(within(tabs).getByRole('link', { name: 'Me' })).toHaveAttribute('aria-current', 'page');
  });

  it('signed out: Me goes to Sign in', { timeout: 20000 }, async () => {
    renderAt('/', 'visitor');
    const tabs = await screen.findByRole('navigation', { name: 'Main tabs' }, W);
    expect(within(tabs).getByRole('link', { name: 'Me' })).toHaveAttribute('href', '/sign-in');
  });

  it('More slides out your pages and the full menu; Escape closes it and focus comes back', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    const user = userEvent.setup();
    const tab = await screen.findByRole('button', { name: 'More' }, W);
    await user.click(tab);
    const menu = await screen.findByRole('dialog', { name: 'More' }, W);
    for (const name of ['My profile', 'Edit profile and links', 'Settings', 'Home', 'Rooms', 'Events', 'Projects', 'Indie Film Lab', 'Members', 'Actors', 'Above-the-Line', 'Below-the-Line']) {
      expect(within(menu).getAllByRole('link', { name: new RegExp(name) }).length).toBeGreaterThan(0);
    }
    expect(within(menu).getByRole('link', { name: /Edit profile and links/ })).toHaveAttribute('href', '/me/edit');
    expect(menu.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More' })).not.toBeInTheDocument(), W);
    await waitFor(() => expect(screen.getByRole('button', { name: 'More' })).toHaveFocus(), W);
  });

  it('signed out: More starts with Sign in and Request an invite', { timeout: 20000 }, async () => {
    renderAt('/', 'visitor');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'More' }, W));
    const menu = await screen.findByRole('dialog', { name: 'More' }, W);
    expect(within(menu).getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/sign-in');
    expect(within(menu).getByRole('link', { name: /Request an invite/ })).toHaveAttribute('href', '/join');
  });

  it('the logo opens the side menu too', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    const user = userEvent.setup();
    const logo = (await screen.findAllByRole('button', { name: 'Open the menu' }, W))[0]!;
    await user.click(logo);
    const menu = await screen.findByRole('dialog', { name: 'More' }, W);
    expect(within(menu).getAllByRole('link', { name: /Rooms/ }).length).toBeGreaterThan(0);
  });

  it('picking a page closes the side menu', { timeout: 20000 }, async () => {
    const router = renderAt('/', 'member');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'More' }, W));
    const menu = await screen.findByRole('dialog', { name: 'More' }, W);
    await user.click(within(menu).getAllByRole('link', { name: /^Members/ })[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/members'), W);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More' })).not.toBeInTheDocument(), W);
  });
});
