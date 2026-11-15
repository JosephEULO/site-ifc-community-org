import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { getAttendance } from '@/core/community';
import { buildViewer } from '@/core/api/mockApi';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const upcomingTitles = () => within(screen.getByRole('list', { name: /Upcoming events|Events that day/ })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('Studio Events (Joey’s Events mockup)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    // The seed events are in November and December 2026.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-15T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('shows the header and filters the list by kind with the tabs', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    expect(await screen.findByRole('heading', { level: 1, name: 'Events' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await screen.findByRole('list', { name: 'Upcoming events' }, W);
    const tabs = screen.getByRole('tablist', { name: 'Event types' });
    // Only kinds the app has; "Panels" and "Community" have nothing behind them.
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['All Events', 'Workshops', 'Screenings', 'Meetups', 'Rough Cuts', 'Lab Series']);
    expect(upcomingTitles()).toHaveLength(6);
    await userEvent.click(within(tabs).getByRole('tab', { name: 'Workshops' }));
    expect(within(tabs).getByRole('tab', { name: 'Workshops' })).toHaveAttribute('aria-selected', 'true');
    expect(upcomingTitles()).toEqual(['Shoot With What You Got: Phone Cinematography', 'Self-Tape Clinic']);
    await userEvent.click(within(tabs).getByRole('tab', { name: 'Meetups' }));
    expect(upcomingTitles()).toEqual(['Collective Mixer: Jersey City', 'Table Read: Member Shorts']);
  });

  it('marks real event days on the calendar and filters the list to a chosen day', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    const calendar = await screen.findByRole('region', { name: 'Events calendar' }, W);
    expect(within(calendar).getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    const day19 = await within(calendar).findByRole('button', { name: /^Thursday, November 19, 1 event/ }, W);
    expect(day19).toHaveAttribute('data-has-events', 'true');
    expect(within(calendar).getByRole('button', { name: /^Sunday, November 15, no events, today/ })).toHaveAttribute('data-today', 'true');
    await screen.findByRole('list', { name: 'Upcoming events' }, W);
    await userEvent.click(day19);
    expect(day19).toHaveAttribute('aria-pressed', 'true');
    expect(upcomingTitles()).toEqual(['Shoot With What You Got: Phone Cinematography']);
    expect(screen.getByRole('status')).toHaveTextContent('Showing events on Thursday, November 19');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(upcomingTitles()).toHaveLength(6);
    // Next month shows December's events.
    await userEvent.click(within(calendar).getByRole('button', { name: 'Next month' }));
    expect(within(calendar).getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    expect(within(calendar).getByRole('button', { name: /^Thursday, December 3, 1 event/ })).toBeInTheDocument();
  });

  it('filters with Find Events once Search Events is pressed', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await screen.findByRole('list', { name: 'Upcoming events' }, W);
    await userEvent.selectOptions(screen.getByLabelText('Location'), 'Online');
    expect(upcomingTitles()).toHaveLength(6);
    await userEvent.click(screen.getByRole('button', { name: 'Search Events' }));
    expect(upcomingTitles()).toEqual(['Rough Cuts: Works-in-Progress Night', 'Self-Tape Clinic']);
    await userEvent.selectOptions(screen.getByLabelText('Event type'), 'Workshop');
    await userEvent.click(screen.getByRole('button', { name: 'Search Events' }));
    expect(upcomingTitles()).toEqual(['Self-Tape Clinic']);
    await userEvent.selectOptions(screen.getByLabelText('Location'), '');
    await userEvent.selectOptions(screen.getByLabelText('Event type'), '');
    await userEvent.selectOptions(screen.getByLabelText('Date'), 'December 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Search Events' }));
    expect(upcomingTitles()).toEqual(['Collective Mixer: Jersey City', 'Table Read: Member Shorts', 'Community Shorts Screening']);
  });

  it('offers Create Event only to accounts that may create events', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await screen.findByRole('list', { name: 'Upcoming events' }, W);
    expect(screen.queryByRole('button', { name: 'Create Event' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Host an Event' })).not.toBeInTheDocument();
  });

  it('lets a moderator create an event from the gold button', async () => {
    useSession.setState({ accountId: 'moderator' });
    renderAt('/events');
    const create = await screen.findByRole('button', { name: 'Create Event' }, W);
    expect(screen.getByRole('heading', { name: 'Host an Event' })).toBeInTheDocument();
    await userEvent.click(create);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('registers through the real RSVP', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    const list = await screen.findByRole('list', { name: 'Upcoming events' }, W);
    const button = await within(list).findByRole('button', { name: 'Register: Self-Tape Clinic' }, W);
    await userEvent.click(button);
    expect(await within(list).findByText('You’re going')).toBeInTheDocument();
    const a = await getAttendance(buildViewer('m-maya'), 'e5');
    expect(a?.mine).toBe('going');
  });

  it('sends visitors to join instead of registering', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/events');
    const list = await screen.findByRole('list', { name: 'Upcoming events' }, W);
    expect(within(list).getAllByRole('link', { name: /Join to register/ })[0]).toHaveAttribute('href', '/join');
  });

  it('shows "Change photo" to the Super Admin and not to members', async () => {
    useSession.setState({ accountId: 'admin' });
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/events'] })} /></QueryClientProvider>);
    await screen.findByRole('heading', { level: 1, name: 'Events' }, W);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Change photo/ }).length).toBeGreaterThan(0));
    // The Super Admin also gets the staff menu on each event.
    expect((await screen.findAllByRole('button', { name: /Staff actions for/ }, W)).length).toBeGreaterThan(0);
    unmount();
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await screen.findByRole('list', { name: 'Upcoming events' }, W);
    expect(screen.queryByRole('button', { name: /Change photo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Staff actions for/ })).not.toBeInTheDocument();
  });
  for (const account of ['member', 'admin', 'visitor'] as const) {
    it(`has no axe violations as ${account}`, async () => {
      globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
      useSession.setState({ accountId: account });
      renderAt('/events');
      await screen.findByRole('heading', { level: 1 }, W);
      await screen.findByRole('list', { name: 'Upcoming events' }, W);
      const result = await axe.run(document.body, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    }, 15000);
  }
});
