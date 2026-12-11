import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoConnections } from '@/core/connections';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

describe('Connections (Builder 2, 2026-11-16)', () => {
  beforeEach(() => {
    resetDemoConnections();
    adminStore.replaceModules({});
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' }); // Maya: Rosa has asked to connect, and she's connected with Theo
  });

  it('shows the menu badge, and accepting a request moves it to My connections', async () => {
    renderAt('/connections/received');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    const item = await within(menu).findByRole('link', { name: /^Connections/ }, W);
    await waitFor(() => expect(item).toHaveTextContent('Connections1 request waiting'), W);
    expect(await screen.findByRole('heading', { level: 1, name: 'Connections' }, W)).toBeInTheDocument();
    // Requests show as member cards: the card's own button accepts, the footer declines.
    const cards = await screen.findByTestId('connection-cards', {}, W);
    expect(within(cards).getByRole('heading', { level: 3, name: 'Rosa Delgado' })).toBeInTheDocument();
    expect(within(cards).getByRole('button', { name: 'Decline Rosa Delgado’s request' })).toBeInTheDocument();
    await userEvent.click(await within(cards).findByRole('button', { name: 'Accept Rosa Delgado’s connection request' }, W));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Accept Rosa/ })).not.toBeInTheDocument(), W);
    await waitFor(() => expect(within(menu).queryByText(/request waiting/)).not.toBeInTheDocument(), W);
    await userEvent.click(screen.getByRole('link', { name: /My connections/ }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Rosa Delgado' }, W)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Rosa Delgado from your connections' })).toBeInTheDocument();
  }, 20_000);

  it('Connect on a member card turns to Pending, and Pending withdraws', async () => {
    renderAt('/members');
    const region = await screen.findByRole('region', { name: /All members/ }, W);
    const connect = await within(region).findByRole('button', { name: 'Connect with Sam Whitlock' }, W);
    await userEvent.click(connect);
    const pending = await within(region).findByRole('button', { name: 'Pending: withdraw your request to Sam Whitlock' }, W);
    await userEvent.click(pending);
    expect(await within(region).findByRole('button', { name: 'Connect with Sam Whitlock' }, W)).toBeInTheDocument();
  }, 20_000);

  it('a profile says Connected beside Message', async () => {
    renderAt('/members/theo-marsh');
    expect(await screen.findByText('Connected', {}, W)).toBeInTheDocument();
  });

  it('is gone from the menu and the page when switched off', async () => {
    adminStore.setModule('connections', false);
    renderAt('/connections');
    expect(await screen.findByText('Connections is switched off', {}, W)).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Main' });
    expect(within(menu).queryByRole('link', { name: /^Connections/ })).not.toBeInTheDocument();
  });
});
