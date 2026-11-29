import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Room Members tab as member cards (Joey, 2026-11-29)', () => {
  afterEach(() => { adminStore.setModule('members', true); });

  it('shows each member as the Members page card: name heading, photo link and the profile button', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/lounge?tab=members');
    const list = await screen.findByTestId('room-member-cards');
    const names = await within(list).findAllByRole('heading', { level: 3 });
    expect(names.length).toBeGreaterThan(0);
    const first = names[0]!.closest('li')!;
    expect(first.className).toMatch(/rounded-xl/);
    expect(first.querySelector('a[href^="/members/"]')).not.toBeNull();
  });

  it('a role on a card filters this Room’s list, not the whole directory', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    const router = renderAt('/spaces/lounge?tab=members');
    const list = await screen.findByTestId('room-member-cards');
    const role = (await within(list).findAllByRole('link')).find((a) => a.getAttribute('href')?.includes('role='))!;
    expect(role.getAttribute('aria-label')).toMatch(/Everyone in this Room who is/);
    await user.click(role);
    expect(router.state.location.pathname).toBe('/spaces/lounge');
    expect(router.state.location.search).toMatch(/tab=members&role=/);
    expect(await screen.findByText(/Showing everyone here who is a/)).toBeInTheDocument();
  });

  it('keeps the short rows while the Members page switch is off', async () => {
    adminStore.setModule('members', false);
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/lounge?tab=members');
    const list = await screen.findByTestId('room-member-cards');
    await within(list).findAllByRole('link');
    expect(within(list).queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  });
});
