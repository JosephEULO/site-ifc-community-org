import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { adminStore } from '@/core/api/adminStore';
import { saveProjectsDirState } from '@/core/projectsDir/mockStore';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 8000 };

describe('Projects page (Joey’s mockup 08, 2026-11-16)', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('filters by stage tab and by a collaboration need, and shows free members the membership note when Member projects is off', async () => {
    adminStore.setModule('member_projects', false);
    useSession.setState({ accountId: 'member' });
    renderAt('/projects');
    const list = await screen.findByRole('region', { name: 'Browse Projects' }, W);
    expect(await within(list).findByRole('heading', { name: 'Graveyard Shift' }, W)).toBeInTheDocument();
    expect(await screen.findByText(/Creating projects comes with the Filmmaker membership/, {}, W)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /In Development/ }));
    await waitFor(() => expect(within(list).queryByRole('heading', { name: 'Graveyard Shift' })).not.toBeInTheDocument(), W);
    expect(within(list).getByRole('heading', { name: 'Shore Shorts' })).toBeInTheDocument();
    expect(within(list).getByRole('heading', { name: 'The Answering Machine' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^All Projects/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Locations Needed/ }, W));
    await waitFor(() => expect(within(list).queryByRole('heading', { name: 'The Answering Machine' })).not.toBeInTheDocument(), W);
    expect(within(list).getByRole('heading', { name: 'Shore Shorts' })).toBeInTheDocument();
  }, 20000);

  it('lets a member follow a project as Interested, separate from asking to join', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/projects');
    const follow = await screen.findByRole('button', { name: /Follow Shore Shorts for updates \(0 interested\)/ }, W);
    await userEvent.click(follow);
    expect(await screen.findByRole('button', { name: /Stop following Shore Shorts \(1 interested\)/ }, W)).toBeInTheDocument();
  }, 20000);

  it('lets a Filmmaker member create a project with its stage, format and needs', async () => {
    useSession.setState({ accountId: 'lab' });
    const router = renderAt('/projects');
    const create = await screen.findByRole('button', { name: 'Create a Project' }, W);
    await waitFor(() => expect(create).toBeEnabled(), W);
    await userEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Create a Project' }, W);
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'Night Bus');
    await userEvent.type(within(dialog).getByLabelText(/^What it’s about/), 'A short set on the last bus out of Newark.');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Stage/), 'pre_production');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Format/), 'Short');
    await userEvent.click(within(dialog).getByLabelText('Cast Needed'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/projects\/pr-new-/), W);
  }, 20000);

  it('lets a free member create projects while Member projects is on, and says when the daily limit frees up', async () => {
    useSession.setState({ accountId: 'member' });
    const now = Date.now();
    saveProjectsDirState({ started: { 'm-maya': [new Date(now - 3_600_000 * 20).toISOString(), new Date(now - 3_600_000).toISOString()] } });
    renderAt('/projects');
    const create = await screen.findByRole('button', { name: 'Create a Project' }, W);
    await waitFor(() => expect(create).toBeEnabled(), W);
    expect(screen.getByText('You can start 1 more project today.')).toBeInTheDocument();
    await userEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Create a Project' }, W);
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'Night Bus');
    await userEvent.type(within(dialog).getByLabelText(/^What it’s about/), 'A short set on the last bus out of Newark.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
    await screen.findByRole('heading', { name: 'Night Bus', level: 1 }, W);
    await userEvent.click(screen.getByRole('link', { name: /All projects/ }));
    expect(await screen.findByText('You’ve started 3 projects today, which is the daily limit. You can start another in about 4 hours.', {}, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a Project' })).not.toBeInTheDocument();
  }, 20000);
});
