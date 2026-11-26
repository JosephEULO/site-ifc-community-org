import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const NEW_TITLE = 'What happens in the Lab';
const OLD_TITLE = "What's inside";

describe('Indie Film Lab page: new look switch (Joey, 2026-11-26)', () => {
  afterEach(() => adminStore.setModule('lab_page_look', false));

  it('starts off: everyone gets the current layout', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/lab');
    expect(await screen.findByRole('heading', { name: OLD_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: NEW_TITLE })).not.toBeInTheDocument();
  });

  it('a Super Admin can try it at /lab?look=new; a member opening the same link gets the current layout', async () => {
    useSession.setState({ accountId: 'admin' });
    const admin = renderAt('/lab?look=new');
    expect(await screen.findByRole('heading', { name: NEW_TITLE })).toBeInTheDocument();
    admin.dispose();
    document.body.innerHTML = '';
    useSession.setState({ accountId: 'member' });
    renderAt('/lab?look=new');
    expect(await screen.findByRole('heading', { name: OLD_TITLE })).toBeInTheDocument();
  });

  it('switched on: a visitor sees the new sections, the apply button and the closed discussions band', async () => {
    adminStore.setModule('lab_page_look', true);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/lab');
    expect(await screen.findByRole('heading', { name: NEW_TITLE })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Coming up in the Lab' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How membership works' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Apply to Join the Lab' })).toHaveAttribute('href', '/lab/apply');
    expect(screen.getByRole('heading', { name: 'Lab discussions' })).toBeInTheDocument();
    expect(screen.getByText(/are for approved members only/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Discussions' })).toHaveAttribute('href', '/lab/apply');
    expect(screen.queryByText(/Free Collective membership comes first/)).not.toBeInTheDocument();
    // No Admin bar, no invite links, no "Sample photo" labels for visitors.
    expect(screen.queryByRole('button', { name: /^Admin/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite links/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Sample photo')).not.toBeInTheDocument();
  });

  it('switched on: a pending applicant sees their status in the banner; the closed band leads to their application', async () => {
    adminStore.setModule('lab_page_look', true);
    useSession.setState({ accountId: 'applicant' }); // Theo, pending
    renderAt('/lab');
    expect(await screen.findByText('Application pending review')).toBeInTheDocument();
    expect(screen.getByText(/are for approved members only/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Discussions' })).toHaveAttribute('href', '/lab/apply');
  });

  it('switched on: an approved Lab member sees the discussions, not the closed band', async () => {
    adminStore.setModule('lab_page_look', true);
    useSession.setState({ accountId: 'lab' });
    renderAt('/lab');
    expect(await screen.findByRole('heading', { name: NEW_TITLE })).toBeInTheDocument();
    expect(await screen.findByText(/Lab challenge cut is locked/)).toBeInTheDocument();
    expect(screen.queryByText(/are for approved members only/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite links/ })).not.toBeInTheDocument();
  });

  it('switched on: the Super Admin opens the Admin panel and invite links from the bar', async () => {
    adminStore.setModule('lab_page_look', true);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/lab');
    const invites = await screen.findByRole('button', { name: /Invite links/ });
    expect(screen.getAllByText('Sample photo').length).toBeGreaterThan(0);
    expect(invites).toHaveAttribute('aria-expanded', 'false');
    await user.click(invites);
    expect(invites).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('heading', { name: 'Invite people to apply to Indie Film Lab' })).toBeInTheDocument();
    const admin = screen.getByRole('button', { name: /^Admin/ });
    await user.click(admin);
    expect(admin).toHaveAttribute('aria-expanded', 'true');
    expect(invites).toHaveAttribute('aria-expanded', 'false');
  });
});
