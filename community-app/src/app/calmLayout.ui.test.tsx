import { fireEvent, render, screen, within } from '@testing-library/react';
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
    fireEvent.click(within(menu).getByRole('button', { name: 'Make and gigs' }));
    expect(within(menu).getByRole('link', { name: 'Job board' })).toBeInTheDocument();
    expect(useLayoutStore.getState().openGroups.create).toBe(true);
  });

  it('keeps the group holding the current page open', async () => {
    renderAt('/jobs');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Job board' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).getByRole('button', { name: 'Make and gigs' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('Home: a short greeting, no banner and no Lab card; events and Rooms as plain lists', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome back/ }, W)).toBeInTheDocument();
    expect(screen.queryByText('Lights. Camera. Community.')).not.toBeInTheDocument();
    expect(screen.queryByText('Enter the Lab')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Coming up' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your Rooms' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Community feed' })).toBeInTheDocument();
  });

  it('Settings › Appearance has no layout choice any more (UI-001); Theme and the rest stay', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/settings');
    expect(await screen.findByRole('heading', { name: 'Appearance' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Calm/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Classic/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Studio/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Layout' })).not.toBeInTheDocument();
  });

  it('a Calm or Classic pick saved in this browser before UI-001 is dropped; open menu groups are kept', async () => {
    useLayoutStore.setState({ choice: null, openGroups: {} }); // this writes the store, so the old copy goes in after it
    window.localStorage.setItem('ifc-layout-v1', JSON.stringify({ state: { choice: 'classic', openGroups: { create: true } }, version: 0 }));
    await useLayoutStore.persist.rehydrate();
    expect(useLayoutStore.getState().choice).toBeNull();
    expect(useLayoutStore.getState().openGroups).toEqual({ create: true });
    const saved = JSON.parse(window.localStorage.getItem('ifc-layout-v1') ?? '{}') as { state?: Record<string, unknown>; version?: number };
    expect(saved.version).toBe(1);
    expect(saved.state).not.toHaveProperty('choice');
  });

  it('the classic look still works when set directly, and its menu lists every page', async () => {
    useLayoutStore.setState({ choice: 'classic' });
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).getByRole('link', { name: 'Job board' })).toBeInTheDocument();
    expect(await screen.findByText('Lights. Camera. Community.', {}, W)).toBeInTheDocument();
  });
});
