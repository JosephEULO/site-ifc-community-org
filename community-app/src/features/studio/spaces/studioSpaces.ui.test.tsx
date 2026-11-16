import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return { router, ...view };
}
const W = { timeout: 8000 };

describe('Spaces page (Joey’s mockup 07, 2026-11-16)', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('shows the tabs, lists Spaces without the Lounge or the Lab, and searches them', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces');
    const views = await screen.findByRole('group', { name: 'Space views' }, W);
    const labels = within(views).getAllByRole('button').map((b) => b.textContent?.replace(/\d+ waiting$/, '').trim());
    expect(labels).toEqual(['All Spaces', 'My Spaces', 'Explore', 'My Invites']);
    const list = await screen.findByRole('region', { name: 'All Spaces' }, W);
    expect(await within(list).findByText('Crew Call', {}, W)).toBeInTheDocument();
    expect(within(list).queryByText('Indie Film Lab')).not.toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('Search Spaces…'), 'writers');
    expect(await within(list).findByText('Writers’ Room'.replace('’', "'"), {}, W)).toBeInTheDocument();
    expect(within(list).queryByText('Crew Call')).not.toBeInTheDocument();
  }, 20000);

  it('lets a member request a Space, which shows in My Requests', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces');
    await userEvent.click(await screen.findByRole('button', { name: /Request a Space/ }, W));
    const dialog = await screen.findByRole('dialog', { name: 'Request a Space' }, W);
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Horror Makers');
    await userEvent.type(within(dialog).getByLabelText(/^Tagline/), 'Scares on a budget.');
    await userEvent.type(within(dialog).getByLabelText(/^What it’s for|^Description/), 'Practical effects, sound design and scaring people.');
    await userEvent.click(within(dialog).getByRole('button', { name: /Send request/ }));
    // The page opens again on its My Requests tab.
    expect(await screen.findByRole('button', { name: /My Requests/, pressed: true }, W)).toBeInTheDocument();
    expect(await screen.findByText('Horror Makers', {}, W)).toBeInTheDocument();
  }, 20000);

  it('lets a Space’s moderator invite a member, who accepts from My Invites', async () => {
    useSession.setState({ accountId: 'moderator' });
    const first = renderAt('/spaces/crew-call?tab=invites');
    const search = await screen.findByLabelText('Member', {}, W);
    await userEvent.type(search, 'Theo');
    await userEvent.click(await screen.findByRole('button', { name: /Theo Marsh/ }, W));
    await userEvent.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText('Invite sent to Theo Marsh.', {}, W)).toBeInTheDocument();
    first.unmount();

    useSession.setState({ accountId: 'applicant' });
    const { router } = renderAt('/spaces/invites');
    const accept = await screen.findByRole('button', { name: /Accept/ }, W);
    expect(screen.getAllByText(/Crew Call/).length).toBeGreaterThan(0);
    await userEvent.click(accept);
    await waitFor(() => expect(router.state.location.pathname).toBe('/spaces/crew-call'), W);
  }, 25000);
});
