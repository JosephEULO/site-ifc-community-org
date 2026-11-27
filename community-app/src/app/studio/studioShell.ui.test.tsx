import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { featureModules } from '@/core/modules/registry';
import { STUDIO_MENU, TOP_BAR_ONLY } from './studioMenu';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

describe('Studio layout shell (Joey’s mockups, 2026-11-15)', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('lists the side menu in Joey’s order (Discover mockup, 2026-11-16), with The Lounge and Help & Support named as in the mockups', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    const names = within(menu).getAllByRole('link').map((a) => a.textContent?.replace(/\s*\d+\s*(unread|requests? waiting)$/, '').trim());
    expect(names.slice(0, 13)).toEqual(['Home', 'The Lounge', 'Discover', 'Members', 'Connections', 'Actors', 'Above-the-Line', 'Below-the-Line', 'Rooms', 'Projects', 'Events', 'Rough Cuts', 'Indie Film Lab']);
    expect(names).toContain('Help & Support');
    expect(names).toContain('Notifications');
    expect(names).not.toContain('Admin');
    expect(names).not.toContain('Search');
  });

  it('marks a people group in the menu on the directory filtered to it', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/members?group=above-the-line');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Above-the-Line' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).getByRole('link', { name: 'Members' })).not.toHaveAttribute('aria-current');
  });

  it('every module has a place in the Studio menu or the top bar', () => {
    const listed = new Set(STUDIO_MENU.flatMap((g) => g.moduleIds).concat(TOP_BAR_ONLY));
    expect(featureModules.filter((m) => !listed.has(m.id)).map((m) => m.id)).toEqual([]);
  });

  it('keeps Admin out of the side menu: it lives in the account menu (Joey, Nov 27)', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Moderation' })).toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('searches from the top bar', async () => {
    useSession.setState({ accountId: 'member' });
    const router = renderAt('/');
    const box = await screen.findByRole('searchbox', { name: 'Search the Collective' }, W);
    await userEvent.type(box, 'cinematographer{Enter}');
    expect(router.state.location.pathname).toBe('/search');
    expect(router.state.location.search).toBe('?q=cinematographer');
  });
});
