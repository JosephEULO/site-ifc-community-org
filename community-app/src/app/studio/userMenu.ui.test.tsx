/** The Studio top bar's user menu (Joey's mockup, 2026-11-15), on the demo backend. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { getMemberById } from '@/core/api';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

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

beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

describe('Studio user menu', () => {
  it('has no Admin for moderators or members', { timeout: 20000 }, async () => {
    for (const id of ['moderator', 'member']) {
      renderAt('/', id);
      const { user, menu } = await openMenu();
      expect(within(menu).queryByRole('menuitem', { name: 'Admin' })).not.toBeInTheDocument();
      await user.keyboard('{Escape}');
      cleanup();
    }
  });

  it('shows the member’s name, My Profile’s choices and the other links', { timeout: 20000 }, async () => {
    renderAt('/', 'admin');
    // The demo switcher button is gone for signed-in people: the user menu is the account button.
    expect(screen.queryByRole('button', { name: /Switch demo account/ })).not.toBeInTheDocument();
    const { menu } = await openMenu();
    const joseph = getMemberById('m-joseph')!;
    expect(within(menu).getByText(joseph.displayName)).toBeInTheDocument();

    const href = (name: string | RegExp) => within(menu).getByRole('menuitem', { name }).getAttribute('href');
    // The picture and name open the profile; My Profile folds open to the rest (MENU-001).
    expect(href(joseph.displayName)).toBe(`/members/${joseph.handle}`);
    expect(within(menu).queryByRole('menuitem', { name: 'Edit Profile' })).not.toBeInTheDocument();
    const user = userEvent.setup();
    const mine = within(menu).getByRole('menuitem', { name: 'My Profile' });
    expect(mine).toHaveAttribute('aria-expanded', 'false');
    await user.click(mine);
    expect(mine).toHaveAttribute('aria-expanded', 'true');
    expect(href('View My Profile')).toBe(`/members/${joseph.handle}`);
    expect(href('Edit Profile')).toBe('/me/edit');
    expect(href('Professional roles')).toBe('/me/edit#roles-h');
    expect(href('Skills')).toBe('/me/edit#skills-h');
    expect(href('Links')).toBe('/me/edit#links-h');
    expect(href('Portfolio')).toBe('/me/edit#portfolio-h');
    expect(href('My Projects')).toBe('/projects');
    expect(href(/My Submissions/)).toBe('/rough-cuts');
    expect(within(menu).getByRole('menuitem', { name: /My Submissions/ })).toHaveTextContent('Rough Cuts');
    expect(href('Saved Items')).toBe('/saved');
    expect(href('Account Settings')).toBe('/settings');
    expect(href('Notification Preferences')).toBe('/settings#notifications');
    expect(href('Help & Support')).toBe('/help');
    expect(within(menu).getByRole('menuitem', { name: 'Log Out' })).toBeInTheDocument();
    await user.click(mine);
    expect(within(menu).queryByRole('menuitem', { name: 'Edit Profile' })).not.toBeInTheDocument();
  });

  it('follows a link', { timeout: 20000 }, async () => {
    const router = renderAt('/', 'member');
    const { user, menu } = await openMenu();
    await user.click(within(menu).getByRole('menuitem', { name: 'Saved Items' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/saved'), W);
  });

  it('Log Out signs out', { timeout: 20000 }, async () => {
    const router = renderAt('/saved', 'member');
    const { user, menu } = await openMenu();
    await user.click(within(menu).getByRole('menuitem', { name: 'Log Out' }));
    await waitFor(() => expect(useSession.getState().accountId).toBe('visitor'), W);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'), W);
  });

  it('View as is for the Super Admin only: no other account has it, even in the preview', { timeout: 40000 }, async () => {
    adminStore.replaceModules({ view_as: true });
    try {
      for (const id of ['member', 'applicant', 'lab', 'moderator']) {
        renderAt('/', id);
        const { menu } = await openMenu();
        expect(within(menu).getByRole('menuitem', { name: 'Log Out' })).toBeInTheDocument();
        expect(menu, id).not.toHaveTextContent(/view as/i);
        expect(within(menu).queryByRole('menuitemradio'), id).not.toBeInTheDocument();
        cleanup();
      }
      renderAt('/', 'admin');
      const { menu } = await openMenu();
      expect(menu).toHaveTextContent(/view as/i);
    } finally { adminStore.replaceModules({}); }
  });

  it('in the demo, a last "Demo: view as" section switches the Super Admin between test accounts; visitors keep the switcher to sign in', { timeout: 20000 }, async () => {
    renderAt('/', 'admin');
    const { user, menu } = await openMenu();
    expect(within(menu).getByText('Demo: view as')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitemradio', { name: /Super-admin/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(menu).getByRole('menuitemradio', { name: /Collective member/ }));
    await waitFor(() => expect(useSession.getState().accountId).toBe('member'), W);

    useSession.setState({ accountId: 'visitor' });
    expect(await screen.findByRole('button', { name: /Switch demo account/ }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Account menu/ })).not.toBeInTheDocument();
  });
});
