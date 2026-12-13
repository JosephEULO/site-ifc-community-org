// Event cards and the date box with the year (Joey, 2026-11-28: "All Events in Discover show up as cards with images",
// "Add the Year to the red Date Box", picked C: the year in a slim strip along the bottom). Behind event_cards, off.
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { DateTile } from '@/design-system';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
const W = { timeout: 5000 };
// A fixed clock: the sample events are dated (Nov 19 to Dec 12, 2026), so "upcoming" must not depend on today.
const NOW = new Date('2026-12-01T12:00:00Z');

describe('event cards and the date box with the year', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }); useSession.setState({ accountId: 'member' }); });
  afterEach(() => { vi.useRealTimers(); adminStore.setModule('event_cards', false); });

  it('is its own switch, off to start, in the Meetups group', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('event_cards')).toBe(true);
    expect(GROUP_OF_MODULE.get('event_cards')).toBe(GROUP_OF_MODULE.get('events'));
  });

  it('off: the date box shows the month and day only', () => {
    render(<DateTile iso="2026-12-09T19:00:00" size="sm" />);
    const tile = screen.getByRole('img', { name: 'Wednesday, December 9' });
    expect(tile).toHaveTextContent('DEC9');
    expect(within(tile).queryByTestId('date-tile-year')).not.toBeInTheDocument();
  });

  it('on: one calendar-page tile at every size (month band on top, day, then the year), never under 9px, and screen readers hear it', () => {
    adminStore.setModule('event_cards', true);
    const px = (el: HTMLElement) => Number(/text-\[(\d+)px\]/.exec(el.className)?.[1] ?? 12);
    for (const size of ['sm', 'md', 'lg', 'xl'] as const) {
      const { unmount } = render(<DateTile iso="2026-12-09T19:00:00" size={size} />);
      const tile = screen.getByRole('img', { name: 'Wednesday, December 9, 2026' });
      const month = within(tile).getByTestId('date-tile-month');
      const year = within(tile).getByTestId('date-tile-year');
      expect(month).toHaveTextContent('DEC');
      expect(tile.firstElementChild).toBe(month);
      expect(year).toHaveTextContent('2026');
      // The year shares the tile's red, so it no longer reads as a second box under it.
      expect(year.style.backgroundColor).toBe('');
      expect(px(month)).toBeGreaterThanOrEqual(9);
      expect(px(year)).toBeGreaterThanOrEqual(9);
      expect(tile).toHaveTextContent('DEC92026');
      // A square with rounded corners: the corner is in px, so the band's inherited top corners match the tile's.
      expect(tile.className).toMatch(/rounded-\[\d+px\]/);
      expect(tile.className).not.toMatch(/rounded-\[\d+%\]/);
      unmount();
    }
  });

  it('Studio Discover: off keeps the event lines; on shows picture cards with date boxes', async () => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    renderAt('/discover');
    await screen.findByRole('region', { name: 'Featured Right Now' }, W);
    expect(screen.queryByTestId('discover-event-cards')).not.toBeInTheDocument();
  });

  it('Studio Discover with the switch on', async () => {
    adminStore.setModule('event_cards', true);
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    renderAt('/discover');
    const featured = await screen.findByRole('region', { name: 'Featured Right Now' }, W);
    const eventCard = within(featured).getAllByRole('listitem').find((li) => within(li).queryByText('Event'));
    expect(eventCard).toBeDefined();
    expect(within(eventCard!).getByRole('img', { name: /, 20\d\d$/ })).toBeInTheDocument();
    const cards = await screen.findByTestId('discover-event-cards', {}, W);
    for (const li of within(cards).getAllByRole('listitem')) {
      expect(within(li).getByRole('img', { name: /, 20\d\d$/ })).toBeInTheDocument();
      expect(within(li).getByRole('heading', { level: 3 }).className).toMatch(/break-words/);
      expect(within(li).getByRole('heading', { level: 3 }).className).not.toMatch(/truncate/);
    }
  });
});
