import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { getEvents } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const chips = () => screen.getByRole('group', { name: 'Show on Discover' });
const section = (name: RegExp | string) => screen.getByRole('region', { name });

describe('Studio Discover (Joey’s mockup, 2026-11-15)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
  });

  it('shows the photo header and one h1', async () => {
    renderAt('/discover');
    expect(await screen.findByRole('heading', { level: 1, name: 'Discover' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Find people, projects, opportunities/)).toBeInTheDocument();
  });

  it('shows real data in its sections', async () => {
    renderAt('/discover');
    const projects = await screen.findByRole('region', { name: /Featured projects/i }, W);
    // The first two open projects from the data, never mockup titles.
    expect(within(projects).getByRole('heading', { name: 'Graveyard Shift' })).toBeInTheDocument();
    expect(within(projects).queryByText(/Eternal|BLINK/)).not.toBeInTheDocument();
    const featured = section(/Featured filmmaker/i);
    expect(within(featured).getByRole('link', { name: /View profile/ })).toHaveAttribute('href', expect.stringMatching(/^\/members\//));
    // The member's own profile is never featured to them.
    expect(within(featured).queryByText('Maya Okafor')).not.toBeInTheDocument();
    const spaces = section('Active Spaces');
    expect(within(spaces).getByRole('heading', { name: 'Lounge' })).toBeInTheDocument();
    const next = (await getEvents()).filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    if (next) expect(within(section('Upcoming Events')).getByRole('link', { name: next.title })).toBeInTheDocument();
  });

  it('filters the sections with the chips', async () => {
    renderAt('/discover');
    await screen.findByRole('region', { name: /Featured projects/i }, W);
    expect(within(chips()).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(within(chips()).getByRole('button', { name: 'Spaces' }));
    expect(within(chips()).getByRole('button', { name: 'Spaces' })).toHaveAttribute('aria-pressed', 'true');
    expect(section('Active Spaces')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Featured projects/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Featured filmmaker/i })).not.toBeInTheDocument();

    await userEvent.click(within(chips()).getByRole('button', { name: 'People' }));
    expect(section(/Featured filmmaker/i)).toBeInTheDocument();
    expect(section('Collaborators to Connect With')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active Spaces' })).not.toBeInTheDocument();

    await userEvent.click(within(chips()).getByRole('button', { name: 'All' }));
    expect(section(/Featured projects/i)).toBeInTheDocument();
    expect(section('Active Spaces')).toBeInTheDocument();
  });

  it('hides a section and its chip when the module is switched off', async () => {
    adminStore.setModule('events', false);
    adminStore.setModule('projects', false);
    renderAt('/discover');
    await screen.findByRole('region', { name: 'Active Spaces' }, W);
    expect(within(chips()).queryByRole('button', { name: 'Events' })).not.toBeInTheDocument();
    expect(within(chips()).queryByRole('button', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Upcoming Events' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Featured projects/i })).not.toBeInTheDocument();
  });

  it('joins a Space from its card', async () => {
    renderAt('/discover');
    const spaces = await screen.findByRole('region', { name: 'Active Spaces' }, W);
    // Maya is already in the Lounge, so it offers Open; Actors' Studio she can join.
    expect(within(spaces).getByRole('link', { name: /Open Lounge/ })).toHaveAttribute('href', '/spaces/lounge');
    await userEvent.click(within(spaces).getByRole('button', { name: "Join Actors' Studio" }));
    expect(await within(section('Active Spaces')).findByRole('link', { name: /Open Actors' Studio/ }, W)).toHaveAttribute('href', '/spaces/actors-studio');
  });

  it('doesn’t offer members the Super Admin’s section settings', async () => {
    renderAt('/discover');
    await screen.findByRole('region', { name: 'Active Spaces' }, W);
    expect(screen.queryByRole('button', { name: 'Change sections' })).not.toBeInTheDocument();
  });
});

describe('Studio Discover for the Super Admin and visitors', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('gives the Super Admin the section settings and the header photo control', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/discover');
    expect(await screen.findByRole('button', { name: 'Change sections' }, W)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Change photo/ })).toBeInTheDocument();
  });

  it('shows visitors Join free and no RSVP button', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/discover');
    await screen.findByRole('region', { name: 'Active Spaces' }, W);
    expect(screen.getAllByRole('link', { name: 'Join free' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^RSVP/ })).not.toBeInTheDocument();
  });
});
