import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useOnline } from '@/core/community/onlineStore';
import { Avatar } from '@/design-system';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const theo = { id: 'm-theo', handle: 'theo-marsh', displayName: 'Theo Marsh', avatar: { from: '#111111', to: '#222222', alt: 'Theo' } };

function wrap(ui: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const bump = () => act(() => { useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 })); });
const dots = (root: HTMLElement) => root.querySelectorAll('[data-online-dot]');

describe('Online dot on every photo (Joey, 2026-11-27)', () => {
  afterEach(() => {
    adminStore.setModule('online_dots', false);
    useOnline.getState().set(new Set());
  });

  it('starts off: no dot on the shared photo, even for someone online', () => {
    useOnline.getState().set(new Set(['m-theo']));
    const { container } = wrap(<Avatar member={theo} size="sm" />);
    expect(dots(container)).toHaveLength(0);
  });

  it('switched on: the dot shows on an online member, follows the presence list, and skips screens with their own dot', () => {
    adminStore.setModule('online_dots', true);
    bump();
    const { container, rerender } = wrap(<Avatar member={theo} size="sm" />);
    expect(dots(container)).toHaveLength(0); // not online yet
    act(() => useOnline.getState().set(new Set(['m-theo'])));
    expect(dots(container)).toHaveLength(1);
    rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Avatar member={theo} size="sm" onlineDot={false} /></MemoryRouter></QueryClientProvider>);
    expect(dots(container)).toHaveLength(0);
  });

  it('switched on: never on a picture that is not a member (a Room or an event has no handle)', () => {
    adminStore.setModule('online_dots', true);
    bump();
    useOnline.getState().set(new Set(['m-theo']));
    const { container } = wrap(<Avatar member={{ id: 'm-theo', displayName: 'A Room', avatar: theo.avatar }} liveAs={null} />);
    expect(dots(container)).toHaveLength(0);
  });
});

describe('Member cards in search (Joey, 2026-11-27)', () => {
  afterEach(() => adminStore.setModule('search_member_cards', false));

  it('starts off: one short line per member', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/search?q=theo');
    const region = await screen.findByRole('region', { name: 'Members' });
    expect(within(region).getByRole('link', { name: /Theo Marsh/ })).toHaveAttribute('href', '/members/theo-marsh');
    expect(within(region).queryByTestId('search-member-cards')).not.toBeInTheDocument();
  });

  it('switched on: the Members page card, with the name as a heading and the role and city line', async () => {
    adminStore.setModule('search_member_cards', true);
    useSession.setState({ accountId: 'member' });
    renderAt('/search?q=theo');
    const region = await screen.findByRole('region', { name: 'Members' });
    expect(within(region).getByTestId('search-member-cards')).toBeInTheDocument();
    expect(await within(region).findByRole('heading', { name: /Theo Marsh/ })).toBeInTheDocument();
    expect(within(region).getByText(/Philadelphia, PA/)).toBeInTheDocument();
  });
});
