import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from './router';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('app shell', () => {
  beforeEach(() => useSession.setState({ accountId: 'member' }));

  it('shows the demo banner on every page', async () => {
    renderAt('/');
    expect(await screen.findByText(/prototype with mock data/i)).toBeInTheDocument();
  });

  it('shows the organisation’s status in the site footer, word for word as the website says it, never "tax-deductible"', async () => {
    renderAt('/');
    const footer = await screen.findByRole('contentinfo', { name: 'Site footer' });
    expect(footer).toHaveTextContent('Incorporated nonprofit · Federal 501(c)(3) recognition pending');
    expect(footer.textContent ?? '').not.toMatch(/deductib/i);
  });

  it('shows the Indie Film Collective logo as a home link', async () => {
    renderAt('/');
    const logos = await screen.findAllByRole('img', { name: 'Indie Film Collective' });
    expect(logos.length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /indie film collective home/i }).length).toBeGreaterThan(0);
  });

  it('shows the Home page’s Admin section (Change banner, the Lab card picture) to the super-admin only, not moderators', async () => {
    useSession.setState({ accountId: 'moderator' });
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Admin/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change banner/ })).not.toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'admin' });
    renderAt('/');
    const admin = await screen.findByRole('button', { name: /^Admin: the Home page/ });
    // Nothing sits on the banner any more; the controls wait in the closed Admin section.
    expect(screen.queryByRole('button', { name: /Change banner/ })).not.toBeInTheDocument();
    expect(admin).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(admin);
    expect(admin).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('button', { name: /Change banner/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Change card picture/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit slides/ })).toBeInTheDocument();
  });

  it('hides Admin from non-admins and shows it to the super-admin', async () => {
    renderAt('/');
    await screen.findAllByRole('navigation', { name: 'Main' });
    expect(screen.queryAllByRole('link', { name: /admin/i })).toHaveLength(0);
  });

  it('shows Admin to the super-admin', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/');
    expect((await screen.findAllByRole('link', { name: /admin/i })).length).toBeGreaterThan(0);
  });

  it('renders the public Lab preview for a visitor with an Apply action', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/lab');
    expect(await screen.findByRole('heading', { name: 'Indie Film Lab', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /apply to join indie film lab/i })).toBeInTheDocument();
    expect(screen.getByText(/for approved members only/i)).toBeInTheDocument();
  });
});
