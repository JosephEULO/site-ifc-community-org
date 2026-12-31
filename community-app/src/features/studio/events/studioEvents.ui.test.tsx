import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { getAttendance } from '@/core/community';
import { buildViewer, createEvent, getEvents } from '@/core/api/mockApi';
import { getEventDirectory, saveFeaturedEvents } from '@/core/eventsDir';
import { assignTier } from '@/core/membership/tiers';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const listTitles = async (name: string | RegExp = 'Upcoming Events') =>
  within(await screen.findByRole('list', { name }, W)).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const tabs = () => screen.getByRole('group', { name: 'Event types' });

describe('Studio Events (Joey’s mockup 09)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    // The seed events are in November and December 2026.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-15T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('shows the header, the seven tabs, the Featured Event and the Upcoming Events grid', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    expect(await screen.findByRole('heading', { level: 1, name: 'Events' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Screenings, meetups, workshops, challenges, and community events/)).toBeInTheDocument();
    expect(within(tabs()).getAllByRole('button').map((t) => t.textContent))
      .toEqual(['All Events', 'Meetups', 'Workshops', 'Screenings', 'Panels & Talks', 'Challenges', 'The Lab']);
    // Nothing is featured yet, so the banner shows the next event, and the grid doesn't repeat it.
    const banner = await screen.findByRole('region', { name: 'Shoot With What You Got: Phone Cinematography' }, W);
    expect(within(banner).getByText('Featured Event')).toBeInTheDocument();
    expect(await listTitles()).toEqual(['Rough Cuts: Works-in-Progress Night', 'Self-Tape Clinic', 'Collective Mixer: Jersey City', 'Table Read: Member Shorts', 'Community Shorts Screening']);
    // Cards have Register too (Joey, 2026-11-16), except a Lab event for someone outside the Lab.
    const grid = screen.getByRole('list', { name: 'Upcoming Events' });
    expect(await within(grid).findByRole('button', { name: 'Register: Self-Tape Clinic' }, W)).toBeInTheDocument();
    expect(within(grid).queryByRole('button', { name: 'Register: Rough Cuts: Works-in-Progress Night' })).not.toBeInTheDocument();
    expect(within(grid).getByText('Lab members')).toBeInTheDocument();
  });

  it('filters by tab; Screenings include Rough Cuts and The Lab shows the Lab’s events', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await listTitles();
    await userEvent.click(within(tabs()).getByRole('button', { name: 'Workshops' }));
    expect(within(tabs()).getByRole('button', { name: 'Workshops' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Featured Event')).not.toBeInTheDocument();
    expect(await listTitles('Workshops')).toEqual(['Shoot With What You Got: Phone Cinematography', 'Self-Tape Clinic']);
    await userEvent.click(within(tabs()).getByRole('button', { name: 'Screenings' }));
    expect(await listTitles('Screenings')).toEqual(['Rough Cuts: Works-in-Progress Night', 'Community Shorts Screening']);
    await userEvent.click(within(tabs()).getByRole('button', { name: 'The Lab' }));
    expect(await listTitles('The Lab')).toEqual(['Rough Cuts: Works-in-Progress Night']);
    await userEvent.click(within(tabs()).getByRole('button', { name: 'Panels & Talks' }));
    expect(await screen.findByText('No events match. Try another tab, place or date.')).toBeInTheDocument();
    // Event Categories switch the tab too.
    await userEvent.click(within(screen.getByRole('region', { name: 'Event Categories' })).getByRole('button', { name: /Meetups/ }));
    expect(await listTitles('Meetups')).toEqual(['Collective Mixer: Jersey City', 'Table Read: Member Shorts']);
  });

  it('searches, filters by place (Online is a place) and by dates, and clears', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await listTitles();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search events' }), 'self-tape');
    expect(await listTitles()).toEqual(['Self-Tape Clinic']);
    expect(screen.getByRole('status')).toHaveTextContent('1 event matches.');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await userEvent.selectOptions(screen.getByLabelText('Location'), 'Online');
    expect(await listTitles()).toEqual(['Shoot With What You Got: Phone Cinematography', 'Rough Cuts: Works-in-Progress Night', 'Self-Tape Clinic']);
    await userEvent.selectOptions(screen.getByLabelText('Location'), 'Jersey City');
    expect(await listTitles()).toEqual(['Collective Mixer: Jersey City']);
    await userEvent.selectOptions(screen.getByLabelText('Location'), '');
    await userEvent.selectOptions(screen.getByLabelText('Dates'), 'Next month');
    expect(await listTitles()).toEqual(['Collective Mixer: Jersey City', 'Table Read: Member Shorts', 'Community Shorts Screening']);
  });

  it('marks event days on the calendar and filters to a chosen day', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    const calendar = await screen.findByRole('region', { name: 'Events calendar' }, W);
    expect(within(calendar).getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    const day19 = await within(calendar).findByRole('button', { name: /^Thursday, November 19, 1 event/ }, W);
    expect(day19).toHaveAttribute('data-has-events', 'true');
    await listTitles();
    await userEvent.click(day19);
    expect(await listTitles('Events on Thursday, November 19')).toEqual(['Shoot With What You Got: Phone Cinematography']);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await listTitles()).toHaveLength(5);
  });

  it('switches to the list, where members register through the real RSVP and it shows in My Events', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await listTitles();
    await userEvent.click(screen.getByRole('button', { name: 'List view' }));
    const list = await screen.findByRole('list', { name: 'Upcoming Events' }, W);
    await userEvent.click(await within(list).findByRole('button', { name: 'Register: Self-Tape Clinic' }, W));
    expect(await within(list).findByText('You’re going')).toBeInTheDocument();
    expect((await getAttendance(buildViewer('m-maya'), 'e5'))?.mine).toBe('going');
    expect(await within(screen.getByRole('region', { name: 'My Events' })).findByRole('link', { name: 'Self-Tape Clinic' }, W)).toBeInTheDocument();
  }, 15000);

  it('sends visitors to join instead of registering, and hides My Events and hosting', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/events');
    await listTitles();
    await userEvent.click(screen.getByRole('button', { name: 'List view' }));
    const list = await screen.findByRole('list', { name: 'Upcoming Events' }, W);
    expect(within(list).getAllByRole('link', { name: /Request an invite to register/ })[0]).toHaveAttribute('href', '/join');
    expect(screen.queryByRole('region', { name: 'My Events' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /an Event/ })).not.toBeInTheDocument();
  });

  it('lets the team create events; free members see who can host', async () => {
    useSession.setState({ accountId: 'member' });
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/events'] })} /></QueryClientProvider>);
    expect(await screen.findByText(/Hosting events comes with Collective\+ Creator/, {}, W)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See memberships' })).toHaveAttribute('href', '/settings#membership');
    unmount();
    useSession.setState({ accountId: 'moderator' });
    renderAt('/events');
    await userEvent.click(await screen.findByRole('button', { name: 'Create an Event' }, W));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('a Filmmaker member submits an event; it waits for the team, who approve it', async () => {
    assignTier('m-maya', 'filmmaker');
    const maya = buildViewer('m-maya');
    const made = await createEvent(maya, { title: 'Night Shoot Meetup', kind: 'Meetup', startsAt: '2026-12-20T23:00:00Z', location: 'Newark, NJ', summary: 'Shoot after dark.' });
    expect(made.ok && made.value.approval).toBe('pending');
    // Not in anyone else's lists until approved.
    expect((await getEvents()).map((e) => e.title)).not.toContain('Night Shoot Meetup');
    expect((await getEventDirectory(buildViewer('m-devon'))).map((x) => x.event.title)).not.toContain('Night Shoot Meetup');
    useSession.setState({ accountId: 'moderator' });
    renderAt('/events');
    const pending = await screen.findByRole('region', { name: /Waiting for approval/ }, W);
    await userEvent.click(within(pending).getByRole('button', { name: 'Approve: Night Shoot Meetup' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /Waiting for approval/ })).not.toBeInTheDocument());
    expect((await getEvents()).map((e) => e.title)).toContain('Night Shoot Meetup');
  });

  it('shows the team’s featured pick in the banner, and only the team can pick', async () => {
    expect((await saveFeaturedEvents(buildViewer('m-maya'), ['e4'])).ok).toBe(false);
    expect((await saveFeaturedEvents(buildViewer('m-joseph'), ['e4'])).ok).toBe(true);
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    expect(await screen.findByRole('region', { name: 'Community Shorts Screening' }, W)).toBeInTheDocument();
    expect(await listTitles()).toContain('Shoot With What You Got: Phone Cinematography');
  });

  it('shows "Change photo" and the staff menu to the Super Admin and not to members', async () => {
    useSession.setState({ accountId: 'admin' });
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/events'] })} /></QueryClientProvider>);
    await screen.findByRole('heading', { level: 1, name: 'Events' }, W);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Change photo/ }).length).toBeGreaterThan(0));
    expect((await screen.findAllByRole('button', { name: /Staff actions for/ }, W)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Feature: / }).length).toBeGreaterThan(0);
    unmount();
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    await listTitles();
    expect(screen.queryByRole('button', { name: /Change photo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Staff actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Feature: / })).not.toBeInTheDocument();
  });

  for (const account of ['member', 'admin', 'visitor'] as const) {
    it(`has no axe violations as ${account}`, async () => {
      globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
      useSession.setState({ accountId: account });
      renderAt('/events');
      await screen.findByRole('heading', { level: 1 }, W);
      await listTitles();
      const result = await axe.run(document.body, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    }, 15000);
  }

  it('shows each event’s photo with its red date tile over the photo’s left side, in List and Grid view (Joey, Nov 16)', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    const tileOk = (tile: Element | null | undefined) => {
      expect(tile).not.toBeNull();
      expect(tile).toHaveClass('shrink-0');
      expect(tile).toHaveAttribute('role', 'img');
      expect(tile?.getAttribute('aria-label')).toMatch(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, [A-Z][a-z]+ \d+/);
    };
    // Grid: the tile on the photo's lower-left corner, half over the photo and half over the card.
    const grid = await screen.findByRole('list', { name: 'Upcoming Events' }, W);
    for (const card of within(grid).getAllByRole('listitem')) {
      const frame = card.querySelector('.event-photo-tile');
      expect(frame?.querySelector('img')).not.toBeNull();
      tileOk(frame?.querySelector('.event-date-tile'));
      expect(frame?.querySelector('.event-date-tile')?.parentElement).toHaveClass('bottom-0', 'left-3', 'translate-y-1/2');
    }
    // List: the photo is back, with the tile centred on its left edge.
    await userEvent.click(await screen.findByRole('button', { name: 'List view' }, W));
    const list = await screen.findByRole('list', { name: 'Upcoming Events' }, W);
    const rows = within(list).getAllByRole('listitem');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const frame = row.querySelector('.event-photo-tile');
      expect(frame?.querySelector('img')).not.toBeNull();
      tileOk(frame?.querySelector('.event-date-tile'));
      expect(frame?.querySelector('.event-date-tile')?.parentElement).toHaveClass('left-0', 'top-1/2');
    }
  });
});

