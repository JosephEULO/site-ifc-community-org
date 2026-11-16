import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { saveStatsMin } from '@/core/directory';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const list = () => screen.findByRole('region', { name: /All members|Above-the-Line|Actors|Below-the-Line|Members by location/ }, W);

describe('Studio Members (Joey’s mockup, 2026-11-16)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
  });

  it('shows the photo header, the group tabs and real member cards with Connect', async () => {
    renderAt('/members');
    expect(await screen.findByRole('heading', { level: 1, name: 'Members' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const tabs = screen.getByRole('group', { name: 'Member groups' });
    expect(within(tabs).getByRole('button', { name: 'All Members' })).toHaveAttribute('aria-pressed', 'true');
    for (const t of ['Actors', 'Above-the-Line', 'Below-the-Line', 'By Location']) expect(within(tabs).getByRole('button', { name: t })).toBeInTheDocument();
    const region = await list();
    expect((await within(region).findAllByRole('button', { name: /^Connect with / }, W)).length).toBeGreaterThan(3);
    // Only your own card keeps View profile.
    expect(within(region).queryAllByRole('link', { name: /View profile/ }).length).toBeLessThanOrEqual(1);
    expect(screen.getByRole('status')).toHaveTextContent(/Showing \d+ of \d+ members/);
  });

  it('hides small counts from members, and shows them to the Super Admin', async () => {
    renderAt('/members');
    await list();
    // The demo has fewer than 50 members, so the stats row stays hidden.
    expect(screen.queryByText('Countries')).not.toBeInTheDocument();
    await saveStatsMin(buildViewer('m-joseph'), 0);
    useSession.setState({ accountId: 'admin' });
    renderAt('/members');
    expect(await screen.findAllByText('Countries', {}, W)).not.toHaveLength(0);
  });

  it('filters by a people group and one of its parts', async () => {
    renderAt('/members?group=below-the-line');
    const region = await list();
    expect(region).toHaveAccessibleName('Below-the-Line');
    const parts = screen.getByRole('group', { name: 'Parts of Below-the-Line' });
    await userEvent.click(within(parts).getByRole('button', { name: 'Camera' }));
    expect(within(parts).getByRole('button', { name: 'Camera' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('saves a member privately, shown in Saved members', async () => {
    renderAt('/members');
    const region = await list();
    const save = (await within(region).findAllByRole('button', { name: /^Save / }, W))[0]!;
    const name = save.getAttribute('aria-label')!.replace(/^Save /, '');
    await userEvent.click(save);
    expect(await screen.findByRole('region', { name: 'Saved members' }, W)).toHaveTextContent(name);
  });

  it('lets a member set their availability, and filters by it', async () => {
    renderAt('/members');
    await list();
    await userEvent.selectOptions(screen.getByLabelText('Your availability'), 'available');
    await userEvent.selectOptions(screen.getByLabelText('Availability'), 'available');
    await userEvent.click(screen.getByRole('button', { name: 'Apply Filters' }));
    expect(await screen.findByRole('status', {}, W)).toHaveTextContent(/Showing \d+ of \d+/);
    expect((await within(await list()).findAllByText('Available for work', {}, W)).length).toBeGreaterThan(0);
  });

  it('shows the Member Spotlight, and staff can verify a member', async () => {
    useSession.setState({ accountId: 'moderator' });
    renderAt('/members');
    expect(await screen.findByRole('region', { name: 'Member Spotlight' }, W)).toBeInTheDocument();
    const region = await list();
    const verify = (await within(region).findAllByRole('button', { name: /^Verify/ }, W))[0]!;
    const before = within(region).getAllByText('Verified').length;
    await userEvent.click(verify);
    await screen.findAllByText('Verified');
    expect(within(await list()).getAllByText('Verified').length).toBeGreaterThan(before);
  });

  it('has a Spotlight tab that shows only the spotlighted members, and the spotlight bio stays short', async () => {
    const user = userEvent.setup();
    renderAt('/members');
    const spot = await screen.findByRole('region', { name: 'Member Spotlight' }, W);
    const name = within(spot).getByRole('heading', { level: 3 }).textContent!.trim();
    expect(spot.querySelector('p.line-clamp-4')).not.toBeNull();
    await user.click(within(screen.getByRole('group', { name: 'Member groups' })).getByRole('button', { name: 'Spotlight' }));
    const region = await screen.findByRole('region', { name: 'Spotlight members' }, W);
    const cards = within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent!.trim());
    expect(cards).toContain(name);
    expect(cards.length).toBeLessThan(10);
  });

  it('shows members no staff controls', async () => {
    renderAt('/members');
    const region = await list();
    await within(region).findAllByRole('button', { name: /^Connect with / }, W);
    expect(within(region).queryByText('Staff')).not.toBeInTheDocument();
  });

  it('shows visitors a join prompt instead of the directory', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/members');
    expect(await screen.findByText('The member directory is for members', {}, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'All members' })).not.toBeInTheDocument();
  });
});

describe('live members on the Members cards (Joey, Nov 16)', () => {
  it('outlines a live member’s card in red, with a bigger LIVE badge that opens their stream', async () => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
    const router = renderAt('/members');
    const watch = await screen.findByRole('link', { name: /^Watch Maya Okafor live: / }, { timeout: 5000 });
    const card = watch.closest('li')!;
    expect(card).toHaveAttribute('data-live');
    expect(card.className).toContain('border-[var(--live-red)]');
    // One badge per live card: the photo leaves it to the link, which is 44px high.
    expect(card.querySelectorAll('.live-badge')).toHaveLength(1);
    expect(watch).toHaveClass('h-11');
    // A member who isn't live keeps the usual border and has no LIVE link.
    const luis = screen.getAllByRole('heading', { level: 3, name: 'Luis Ferreira' })[0]!.closest('li')!;
    expect(luis).not.toHaveAttribute('data-live');
    expect(within(luis).queryByRole('link', { name: /^Watch / })).toBeNull();
    await userEvent.click(watch);
    expect(router.state.location.pathname).toMatch(/^\/live\//);
  });
});
