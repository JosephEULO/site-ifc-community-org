import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
// A fixed clock: the sample events are dated (Nov 19 to Dec 12, 2026), so "upcoming" must not depend on today.
const NOW = new Date('2026-12-01T12:00:00Z');
const tabs = () => screen.getByRole('group', { name: 'Show on Discover' });
const section = (name: RegExp | string) => screen.getByRole('region', { name });
const featuredNow = () => screen.findByRole('region', { name: 'Featured Right Now' }, W);

describe('Studio Discover v2 (Joey’s mockup, 2026-11-16)', () => {
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
  });

  it('shows the photo header and one h1', async () => {
    renderAt('/discover');
    expect(await screen.findByRole('heading', { level: 1, name: 'Discover' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Find people, projects, opportunities/)).toBeInTheDocument();
  });

  it('features real projects, events, Rooms and casting calls, one kind after another', async () => {
    renderAt('/discover');
    const row = await featuredNow();
    const cards = within(row).getAllByRole('listitem');
    expect(cards.length).toBeGreaterThan(3);
    // The first open project from the data, never a mockup title.
    expect(within(cards[0]!).getByText('Project')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Graveyard Shift' })).toHaveAttribute('href', expect.stringMatching(/^\/(projects|challenges)\//));
    expect(within(row).queryByText(/Eternal \(Series\)|The Help Next Door/)).not.toBeInTheDocument();
    expect(within(cards[1]!).getByText('Event')).toBeInTheDocument();
    expect(within(cards[2]!).getByText('Room')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Show more featured' })).toBeInTheDocument();
  });

  it('opens a category’s panel with what it includes, and closes it', async () => {
    renderAt('/discover');
    await featuredNow();
    const tile = screen.getByRole('button', { name: /Above-the-Line/ });
    expect(tile).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(tile);
    expect(tile).toHaveAttribute('aria-expanded', 'true');
    const panel = section('Above-the-Line');
    for (const part of ['Directors', 'Producers', 'Writers', 'Creators', 'Executive Producers', 'Development']) {
      expect(within(panel).getByRole('link', { name: new RegExp(`^${part}`) })).toBeInTheDocument();
    }
    expect(within(panel).getByRole('link', { name: /^Writers/ })).toHaveAttribute('href', '/members?group=above-the-line&part=writers');
    expect(within(panel).getByRole('link', { name: /Browse Above-the-Line/ })).toHaveAttribute('href', '/members?group=above-the-line');
    await userEvent.click(within(panel).getByRole('button', { name: 'Close Above-the-Line' }));
    expect(screen.queryByRole('region', { name: 'Above-the-Line' })).not.toBeInTheDocument();
    expect(tile).toHaveFocus();

    // Below-the-Line lists Joey's departments: five tiles and "+3 more", under a "Departments" heading with the count;
    // Hair & Makeup and Wardrobe are two departments (Joey, Nov 16).
    await userEvent.click(screen.getByRole('button', { name: /Below-the-Line/ }));
    const btl = section('Below-the-Line');
    expect(within(btl).getByText('Departments')).toBeInTheDocument();
    expect(within(btl).getByText('8 departments')).toBeInTheDocument();
    for (const part of ['Camera', 'Lighting & Grip', 'Sound', 'Art Department', 'Hair & Makeup']) {
      expect(within(btl).getByRole('link', { name: new RegExp(`^${part.replace(/[&,]/g, '.')}`) })).toBeInTheDocument();
    }
    expect(within(btl).getByRole('link', { name: '+3 more in Below-the-Line' })).toHaveAttribute('href', '/members?group=below-the-line');
    expect(within(btl).queryByText('Includes:')).toBeNull();
  });

  it('shows each panel’s real content: date tiles, people counts, pay badges and a Hosts icon of its own (Joey, Nov 16)', { timeout: 15000 }, async () => {
    renderAt('/discover');
    await featuredNow();
    const category = (name: RegExp) => screen.getAllByRole('button', { name }).find((b) => b.hasAttribute('aria-expanded'))!;
    // Actors: "Performers" with how many members, each part with its own count; Hosts no longer uses Voice's mic.
    await userEvent.click(category(/^Actors/));
    const actors = section('Actors');
    expect(within(actors).getByText('Performers')).toBeInTheDocument();
    expect((await within(actors).findAllByText(/^\d+ members?$/, {}, { timeout: 3000 })).length).toBeGreaterThan(0);
    const hosts = within(actors).getByRole('link', { name: /^Hosts/ });
    expect(hosts).toHaveTextContent(/\d+ members?/);
    const iconOf = (a: HTMLElement) => a.querySelector('svg path')?.getAttribute('d');
    expect(iconOf(hosts)).not.toBe(iconOf(within(actors).getByRole('link', { name: /^Voice/ })));
    // Events: the red date tile on each, "Coming up" and the count.
    await userEvent.click(category(/^Events/));
    const events = section('Events');
    expect(within(events).getByText('Coming up')).toBeInTheDocument();
    expect(within(events).getByText(/^\d+ events?$/)).toBeInTheDocument();
    const eventLinks = within(events).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/events/'));
    expect(eventLinks.length).toBeGreaterThan(0);
    for (const a of eventLinks) expect(a.querySelector('.event-date-tile')).not.toBeNull();
    // Job Board: "Open gigs", each with its pay and dates.
    await userEvent.click(category(/^Job Board/));
    const jobs = section('Job Board');
    expect(within(jobs).getByText('Open gigs')).toBeInTheDocument();
    expect(within(jobs).getByText(/^\d+ open$/)).toBeInTheDocument();
    expect(within(jobs).getByRole('link', { name: /Gaffer for a 3-day short.*Dec 5 to 7.*\$400\/day/ })).toBeInTheDocument();
    // Spaces: covers and member counts.
    await userEvent.click(category(/^Rooms/));
    const spaces = section('Rooms');
    expect(within(spaces).getByText('Popular Rooms')).toBeInTheDocument();
    expect(within(spaces).getAllByRole('link', { name: /\d+ members?$/ }).length).toBeGreaterThan(0);
  });

  it('no longer has Getting started, which moved to Home (owner, Dec 23, 2026)', async () => {
    renderAt('/discover');
    await featuredNow();
    expect(section('People to Connect With')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Getting started' })).not.toBeInTheDocument();
  });

  it('shows real people with Connect, and projects and events, in the bottom row', async () => {
    renderAt('/discover');
    await featuredNow();
    const people = section('People to Connect With');
    expect((await within(people).findAllByRole('button', { name: /^Connect with / }, W)).length).toBeGreaterThan(0);
    expect(within(people).queryByRole('link', { name: /View profile/ })).not.toBeInTheDocument();
    expect(within(people).queryByText('Maya Okafor')).not.toBeInTheDocument();
    expect(within(section('Active Projects')).getByRole('link', { name: 'Graveyard Shift' })).toBeInTheDocument();
    const next = (await getEvents()).filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    if (next) expect(within(section('Upcoming Events')).getByRole('link', { name: next.title })).toBeInTheDocument();
  });

  it('goes back to View profile when Connections is switched off', async () => {
    adminStore.setModule('connections', false);
    try {
      renderAt('/discover');
      await featuredNow();
      const links = within(section('People to Connect With')).getAllByRole('link', { name: /View profile/ });
      expect(links[0]).toHaveAttribute('href', expect.stringMatching(/^\/members\//));
      expect(within(section('People to Connect With')).queryByRole('button', { name: /^Connect with / })).not.toBeInTheDocument();
    } finally {
      adminStore.setModule('connections', true);
    }
  });

  it('filters the page with the tabs', async () => {
    renderAt('/discover');
    await featuredNow();
    expect(within(tabs()).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(within(tabs()).getByRole('button', { name: 'Rooms' }));
    expect(section('Active Rooms')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Featured Right Now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active Projects' })).not.toBeInTheDocument();

    await userEvent.click(within(tabs()).getByRole('button', { name: 'People' }));
    expect(section(/Featured filmmaker/i)).toBeInTheDocument();
    expect(section('People to Connect With')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Find Talent/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Work & Paid Gigs/ })).not.toBeInTheDocument();

    await userEvent.click(within(tabs()).getByRole('button', { name: 'Projects' }));
    expect(section('Active Projects')).toBeInTheDocument();
    expect(section(/Featured projects/i)).toBeInTheDocument();

    await userEvent.click(within(tabs()).getByRole('button', { name: 'All' }));
    expect(await featuredNow()).toBeInTheDocument();
  });

  it('Near Me: off to start; on, the menu and Discover show what is near her (owner, Dec 23, 2026)', { timeout: 20000 }, async () => {
    renderAt('/discover');
    await featuredNow();
    expect(within(tabs()).queryByRole('button', { name: 'Near Me' })).not.toBeInTheDocument();
    cleanup();
    adminStore.setModule('near_me', true);
    try {
      renderAt('/discover');
      await featuredNow();
      await userEvent.click(within(tabs()).getByRole('button', { name: 'Near Me' }));
      const people = await screen.findByRole('region', { name: 'People' });
      expect(within(people).getAllByRole('listitem').length).toBeGreaterThan(0);
      expect(within(people).queryByRole('heading', { name: 'Maya Okafor' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Featured Right Now' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Projects' })).toBeInTheDocument();
      // People Near Me is its own option: the people alone.
      await userEvent.click(within(tabs()).getByRole('button', { name: 'People Near Me' }));
      expect(await screen.findByRole('region', { name: 'People Near Me' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Projects' })).not.toBeInTheDocument();
      cleanup();
      renderAt('/near-me');
      expect(await screen.findByRole('heading', { level: 1, name: 'Near Me' }, { timeout: 8000 })).toBeInTheDocument();
      expect(await screen.findByRole('region', { name: 'Projects' })).toBeInTheDocument();
    } finally {
      adminStore.setModule('near_me', false);
    }
  });

  it('joins a Room from the Rooms tab', async () => {
    renderAt('/discover');
    await featuredNow();
    await userEvent.click(within(tabs()).getByRole('button', { name: 'Rooms' }));
    const spaces = section('Active Rooms');
    expect(within(spaces).getByRole('link', { name: /Open Lounge/ })).toHaveAttribute('href', '/spaces/lounge');
    await userEvent.click(within(spaces).getByRole('button', { name: "Join Actors' Studio" }));
    expect(await within(section('Active Rooms')).findByRole('link', { name: /Open Actors' Studio/ }, W)).toHaveAttribute('href', '/spaces/actors-studio');
  });

  it('hides a tab, a tile and its featured cards when the module is switched off', async () => {
    adminStore.setModule('events', false);
    adminStore.setModule('projects', false);
    renderAt('/discover');
    const row = await featuredNow();
    expect(within(tabs()).queryByRole('button', { name: 'Events' })).not.toBeInTheDocument();
    expect(within(tabs()).queryByRole('button', { name: 'Projects' })).not.toBeInTheDocument();
    expect(within(row).queryByText('Event')).not.toBeInTheDocument();
    expect(within(row).queryByText('Project')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Meet, Learn/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active Projects' })).not.toBeInTheDocument();
  });

  it('doesn’t offer members the Super Admin’s section settings', async () => {
    renderAt('/discover');
    await featuredNow();
    expect(screen.queryByRole('button', { name: 'Change sections' })).not.toBeInTheDocument();
  });
});

describe('Studio Discover for the Super Admin and visitors', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('gives the Super Admin the section settings and the photo controls', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/discover');
    expect(await screen.findByRole('button', { name: 'Change sections' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Change photo/ }).length).toBeGreaterThan(0);
  });

  it('shows visitors Request an invite, and no casting or job tiles', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/discover');
    await featuredNow();
    expect(screen.getAllByRole('link', { name: 'Request an invite' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Auditions & Roles/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Work & Paid Gigs/ })).not.toBeInTheDocument();
  });
});

describe('The member directory’s people groups', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'classic', openGroups: {} }));

  it('filters to Above-the-Line and one of its parts from the address', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/members?group=above-the-line&part=directors');
    const groups = await screen.findByRole('group', { name: 'People groups' }, W);
    expect(within(groups).getByRole('button', { name: 'Above-the-Line' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('group', { name: 'Parts of Above-the-Line' })).getByRole('button', { name: 'Directors' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(groups).getByRole('button', { name: 'All members' }));
    expect(screen.queryByRole('group', { name: 'Parts of Above-the-Line' })).not.toBeInTheDocument();
  });
});
