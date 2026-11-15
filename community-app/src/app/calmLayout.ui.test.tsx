import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from './router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore, defaultLayout } from '@/core/layout';
import { groupModules, NAV_GROUPS, HEADER_MODULE_IDS } from '@/core/layout/navGroups';
import { featureModules as MODULES } from '@/core/modules/registry';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
const W = { timeout: 5000 };

describe('calm layout (Joey, 2026-11-15: "cluttered", "busy")', () => {
  beforeEach(() => {
    useSession.setState({ accountId: 'admin' });
    useLayoutStore.setState({ choice: 'calm', openGroups: {} });
  });

  it('studio is the default layout, calm and classic stay available', () => {
    expect(defaultLayout()).toBe('studio');
  });

  it('every page in the menu has a group, so the calm menu never hides one', () => {
    const grouped = new Set(NAV_GROUPS.flatMap((g) => g.moduleIds).concat(HEADER_MODULE_IDS));
    expect(MODULES.filter((m) => !grouped.has(m.id)).map((m) => m.id)).toEqual([]);
    // And an unknown module still shows, under More.
    const extra = { ...MODULES[0]!, id: 'brand-new', label: 'Brand new', path: '/new' };
    expect(groupModules([...MODULES, extra]).at(-1)).toMatchObject({ id: 'more', modules: [extra] });
  });

  it('puts data-layout on the page and shows a grouped menu whose groups open and close', async () => {
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(document.documentElement.dataset.layout).toBe('calm');
    expect(within(menu).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).queryByRole('link', { name: 'Job board' })).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('button', { name: 'Make and work' }));
    expect(within(menu).getByRole('link', { name: 'Job board' })).toBeInTheDocument();
    expect(useLayoutStore.getState().openGroups.create).toBe(true);
  });

  it('keeps the group holding the current page open', async () => {
    renderAt('/jobs');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Job board' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).getByRole('button', { name: 'Make and work' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('Home: a short greeting, no banner and no Lab card; events and Spaces as plain lists', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome back/ }, W)).toBeInTheDocument();
    expect(screen.queryByText('Lights. Camera. Community.')).not.toBeInTheDocument();
    expect(screen.queryByText('Enter the Lab')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Coming up' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your Spaces' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Community feed' })).toBeInTheDocument();
  });

  it('switches back to classic from Settings, and the classic menu lists every page', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/settings');
    fireEvent.click(await screen.findByRole('radio', { name: /Classic/ }, W));
    expect(useLayoutStore.getState().choice).toBe('classic');
    cleanup();
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Job board' })).toBeInTheDocument();
    expect(await screen.findByText('Lights. Camera. Community.', {}, W)).toBeInTheDocument();
  });
});
