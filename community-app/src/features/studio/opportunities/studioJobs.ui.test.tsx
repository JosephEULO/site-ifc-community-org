import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { resetDemoCollab } from '@/core/collab';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const list = () => screen.findByRole('region', { name: /Open Jobs|Paid Gigs|Crew Calls|Remote|Saved|My Jobs/ }, W);

describe('Studio Job Board (Builder 2, 2026-11-16)', () => {
  beforeEach(() => {
    resetDemoCollab();
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
  });

  it('shows the header, tabs, jobs with their rate, and the departments', async () => {
    renderAt('/jobs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Job Board' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const tabs = screen.getByRole('group', { name: 'Kinds of job' });
    expect(within(tabs).getByRole('button', { name: 'All Jobs' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tabs).queryByRole('button', { name: 'My Jobs' })).not.toBeInTheDocument();
    const region = await list();
    expect(await within(region).findByRole('link', { name: 'Set PAs for a weekend shoot' }, W)).toBeInTheDocument();
    expect(within(region).getByText('$200/day · Day rate')).toBeInTheDocument();
    expect(within(region).getByText('4 openings')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Departments' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Job Spotlight' })).toBeInTheDocument();
  });

  it('filters by kind, department and experience', async () => {
    renderAt('/jobs');
    await within(await list()).findByRole('link', { name: 'Set PAs for a weekend shoot' }, W);
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of job' })).getByRole('button', { name: 'Remote' }));
    let region = await list();
    expect(within(region).getByRole('link', { name: 'Colorist for a festival short' })).toBeInTheDocument();
    expect(within(region).queryByRole('link', { name: 'Set PAs for a weekend shoot' })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of job' })).getByRole('button', { name: 'All Jobs' }));
    await userEvent.selectOptions(screen.getByLabelText('Experience'), 'entry');
    region = await list();
    expect(within(region).getByRole('link', { name: 'Set PAs for a weekend shoot' })).toBeInTheDocument();
    expect(within(region).queryByRole('link', { name: 'Production sound mixer, 2 days' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Departments' })).getByRole('button', { name: /Sound/ }));
    region = await list();
    expect(within(region).getByRole('link', { name: 'Production sound mixer, 2 days' })).toBeInTheDocument();
    expect(within(region).queryByRole('link', { name: 'Set PAs for a weekend shoot' })).not.toBeInTheDocument();
  });

  it('opens a job and applies to it', async () => {
    renderAt('/jobs/job-pa');
    expect(await screen.findByRole('heading', { level: 1, name: 'Set PAs for a weekend shoot' }, W)).toBeInTheDocument();
    expect(screen.getByText('People needed').nextSibling).toHaveTextContent('4');
    await userEvent.click(screen.getByRole('button', { name: 'Apply now' }));
    const dialog = await screen.findByRole('dialog', {}, W);
    await userEvent.type(within(dialog).getByLabelText(/Why you’re right/), 'Two seasons as a PA on student films.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText(/You applied on/, {}, W)).toBeInTheDocument();
  });

  it('lets a Filmmaker post a job with how many people it needs', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa, Filmmaker tier
    renderAt('/jobs');
    await userEvent.click(await screen.findByRole('button', { name: 'Post a Job' }, W));
    const dialog = await screen.findByRole('dialog', {}, W);
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Grips for a night exterior');
    await userEvent.type(within(dialog).getByLabelText('Rate'), '$250/day');
    await userEvent.clear(within(dialog).getByLabelText('People needed'));
    await userEvent.type(within(dialog).getByLabelText('People needed'), '3');
    await userEvent.type(within(dialog).getByLabelText('About the job'), 'Two nights on a rooftop in Newark.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post job' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of job' })).getByRole('button', { name: 'My Jobs' }));
    const region = await list();
    expect(await within(region).findByRole('link', { name: 'Grips for a night exterior' }, W)).toBeInTheDocument();
    expect(within(region).getByText('3 openings')).toBeInTheDocument();
   }, 20_000);
});
