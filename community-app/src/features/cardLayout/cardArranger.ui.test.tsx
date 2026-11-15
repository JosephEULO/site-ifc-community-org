import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { arrangeCards, CARD_PAGES, getCardLayout, moveCard } from '@/core/cardLayout';
import { useLayoutStore } from '@/core/layout';
import { buildViewer } from '@/core/api/mockApi';

function renderHome() {
  const view = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} /></QueryClientProvider>);
  return view;
}
const W = { timeout: 5000 };
const cardsIn = (name: string) => [...screen.getByRole('list', { name }).querySelectorAll(':scope > [role="listitem"]')].map((li) => li.querySelector('span.mr-auto')?.textContent);

describe('card layout rules', () => {
  it('keeps every default card once, adds new cards, drops unknown ones', () => {
    const d = CARD_PAGES.home;
    expect(arrangeCards(d, { middle: ['lab-card', 'nope', 'lab-card'], right: ['your-spaces'] })).toEqual({
      middle: ['lab-card', 'featured-projects', 'community-glance', 'featured-members'],
      right: ['your-spaces', 'members-online', 'upcoming-events'],
    });
    expect(arrangeCards(d, null)).toEqual(d);
    expect(moveCard({ a: ['x', 'y'], b: [] }, 'x', 'b', 0)).toEqual({ a: ['y'], b: ['x'] });
  });
});

describe('arranging Home cards (Joey, 2026-11-15)', () => {
  beforeEach(() => { useLayoutStore.setState({ choice: 'studio', openGroups: {} }); window.localStorage.removeItem('ifc-card-layouts-v1'); });

  it('a member moves cards with the Move buttons, it is saved to their account, and Reset goes back', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    const view = renderHome();
    await user.click(await screen.findByRole('button', { name: 'Arrange cards' }, W));
    expect(cardsIn('Center column cards')).toEqual(['Featured projects', 'Community at a Glance', 'Featured members', 'Your Spaces']);
    await user.click(screen.getByRole('button', { name: 'Move Your Spaces up' }));
    await user.click(screen.getByRole('button', { name: 'Move Indie Film Lab to Center column' }));
    expect(cardsIn('Center column cards')).toEqual(['Featured projects', 'Community at a Glance', 'Your Spaces', 'Featured members', 'Indie Film Lab']);
    // Each card's handle can be picked up from the keyboard too.
    expect(screen.getByRole('button', { name: /^Move Featured projects, 1 of 5/ })).toHaveAttribute('aria-roledescription', 'sortable');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    // Saved to the account: it comes back after signing in again.
    const me = buildViewer('m-maya');
    expect((await getCardLayout(me, 'home'))?.middle).toEqual(['featured-projects', 'community-glance', 'your-spaces', 'featured-members', 'lab-card']);
    view.unmount();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Arrange cards' }, W));
    expect(cardsIn('Center column cards')).toEqual(['Featured projects', 'Community at a Glance', 'Your Spaces', 'Featured members', 'Indie Film Lab']);
    await user.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(cardsIn('Center column cards')).toEqual(['Featured projects', 'Community at a Glance', 'Featured members', 'Your Spaces']);
    expect(await getCardLayout(me, 'home')).toBeNull();
  });

  it('shows Community at a Glance with live counts', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    const card = (await screen.findByRole('heading', { name: 'Community at a Glance' }, W)).closest('section')!;
    const { getCommunityStats } = await import('@/core/api');
    const s = (await getCommunityStats())!;
    expect(card).toHaveTextContent(`${s.members.toLocaleString('en-US')}Members`);
    expect(card).toHaveTextContent(`${s.upcomingEvents.toLocaleString('en-US')}Upcoming Events`);
    expect(card).not.toHaveTextContent('16,482');
  });

  it('visitors see the default order with no Arrange button', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderHome();
    await screen.findByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('button', { name: 'Arrange cards' })).not.toBeInTheDocument();
  });
});
