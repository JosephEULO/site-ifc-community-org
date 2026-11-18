/** Admin, Front site (Joey, Nov 18; file 70): a switch for each front-site section, for the Super Admin. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { getFrontSiteSections, readSections } from '@/core/frontSite';
import { FrontSitePanel } from './FrontSitePanel';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
const LABELS = ['Our purpose', 'How it works', 'Indie Film Lab', 'Events', 'A Space for Every One', 'A look inside', 'Join'];

describe('front site sections in Admin', () => {
  it('reads missing sections as on and drops unknown ones', () => {
    expect(readSections({ events: false, hero: false })).toEqual({ about: true, how: true, lab: true, events: false, community: true, preview: true, join: true });
    expect(readSections(null).join).toBe(true);
  });

  it('has a switch for each section, all on to start, and saves a change', { timeout: 20000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=frontsite');
    const panel = await screen.findByRole('region', { name: 'Front site sections' }, W);
    for (const label of LABELS) expect(within(panel).getByRole('switch', { name: label })).toHaveAttribute('aria-checked', 'true');
    expect(within(panel).queryByRole('switch', { name: /hero|footer/i })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole('switch', { name: 'Events' }));
    await waitFor(() => expect(within(panel).getByRole('switch', { name: 'Events' })).toHaveAttribute('aria-checked', 'false'), W);
    expect((await getFrontSiteSections()).events).toBe(false);
    expect(adminStore.audit()[0]).toMatchObject({ area: 'site', summary: 'Changed the front site sections', detail: 'events off' });
  });

  it('says where to turn it back on when the module is off', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ front_site: false });
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=frontsite');
    expect(await screen.findByRole('link', { name: 'Turn it on in Modules' }, W)).toHaveAttribute('href', '/admin?tab=modules');
  });

  // Joey, Nov 18: "Admin panel should only be available to super Admins".
  for (const who of ['moderator', 'member'] as const) {
    it(`is not there at all for a ${who === 'moderator' ? 'Moderator' : 'Member'}, even opened by its address`, { timeout: 20000 }, async () => {
      useSession.setState({ accountId: who });
      renderAt('/admin?tab=frontsite');
      expect(await screen.findByText('Admins only', undefined, W)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Front site' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Front site sections' })).not.toBeInTheDocument();
      expect(screen.queryAllByRole('switch')).toHaveLength(0);
    });

    it(`shows nothing to a ${who === 'moderator' ? 'Moderator' : 'Member'} if the panel is ever placed elsewhere`, async () => {
      useSession.setState({ accountId: who });
      const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><FrontSitePanel /></MemoryRouter></QueryClientProvider>);
      expect(container).toBeEmptyDOMElement();
    });
  }

  it('shows the Front site tab to the Super Admin', { timeout: 20000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin');
    expect(await screen.findByRole('button', { name: 'Front site' }, W)).toBeInTheDocument();
  });
});
