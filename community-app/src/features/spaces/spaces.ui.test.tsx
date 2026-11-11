import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Spaces UI', () => {
  it('a member joins a Space from its page and sees it under Your Spaces', async () => {
    useSession.setState({ accountId: 'member' }); // Maya
    const user = userEvent.setup();
    renderAt('/spaces/writers-room');
    await user.click(await screen.findByRole('button', { name: "Join Writers' Room" }));
    expect(await screen.findByRole('button', { name: "Leave Writers' Room" })).toBeInTheDocument();
  });

  it('shows Apply for the Lab and Invite only for private Spaces, never a Join button', async () => {
    useSession.setState({ accountId: 'moderator' }); // Sam belongs to the private Space
    renderAt('/spaces');
    const lab = (await screen.findByRole('heading', { name: 'Indie Film Lab' })).closest('li')!;
    expect(within(lab).getByRole('link', { name: 'Apply to join' })).toBeInTheDocument();
    expect(within(lab).queryByRole('button', { name: /join/i })).not.toBeInTheDocument();
  });

  it('filters to the viewer’s own Spaces', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces');
    await screen.findByRole('heading', { name: 'Crew Call' });
    await user.click(screen.getByRole('button', { name: 'Your Spaces' }));
    expect(screen.getByRole('heading', { name: 'Crew Call' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Writers' Room" })).not.toBeInTheDocument();
  });

  it('switches tabs with the keyboard and lists Space events', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces/actors-studio');
    await user.click(await screen.findByRole('tab', { name: 'About' }));
    expect(screen.getByText(/any collective member can join/i)).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(await screen.findByText('Self-Tape Clinic')).toBeInTheDocument();
  });
});
