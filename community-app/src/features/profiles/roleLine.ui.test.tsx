import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { getMember } from '@/core/api/mockApi';
import { rankedRoleLabels } from '@/core/taxonomy';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('role line under names', () => {
  it('shows every role on one line separated by slashes, and each opens the directory filtered to it', async () => {
    useSession.setState({ accountId: 'member' });
    const rosa = (await getMember('rosa-delgado'))!;
    const labels = rankedRoleLabels(rosa.roles).map((r) => r.label);
    const user = userEvent.setup();
    const router = renderAt('/members/rosa-delgado');
    const heading = await screen.findByRole('heading', { level: 1, name: 'Rosa Delgado' });
    const line = heading.nextElementSibling as HTMLElement;
    expect(line.textContent).toBe(`Roles: ${labels.join(' / ')}`);
    const second = rankedRoleLabels(rosa.roles)[1]!;
    await user.click(within(line).getByRole('link', { name: second.label }));
    expect(router.state.location.pathname + router.state.location.search).toBe(`/members?role=${second.role.id}`);
    expect(await screen.findByRole('heading', { level: 2, name: 'Rosa Delgado' })).toBeInTheDocument();
    expect((screen.getByLabelText('Role') as HTMLSelectElement).value).toBe(second.role.id);
  });

  it('inside a Space, a role opens that Space’s member list filtered to the role', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    const router = renderAt('/spaces/lounge?tab=members');
    const list = await screen.findByRole('tabpanel');
    const firstRole = (await within(list).findAllByRole('link', { name: /.+/ })).find((a) => a.getAttribute('href')?.includes('role='))!;
    await user.click(firstRole);
    expect(router.state.location.search).toMatch(/tab=members&role=/);
    expect(await screen.findByText(/Showing everyone here who is a/)).toBeInTheDocument();
  });
});
