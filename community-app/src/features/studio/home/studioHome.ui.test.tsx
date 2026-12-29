import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { fillRich } from '@/test/richText';

function renderHome() {
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const hrefOf = (el: HTMLElement) => el.getAttribute('href');

describe('Studio Home (Joey’s mockup, 2026-11-15)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    // Only the clock is faked, so "upcoming" is steady: the seed's first event (Nov 19) is then in the past.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('greets a member by first name with Share an Update and Find Collaborators', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome back, Maya.' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('Your creative home to connect, collaborate, and bring ideas to life.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share an Update' })).toBeInTheDocument();
    expect(hrefOf(screen.getByRole('link', { name: 'Find Collaborators' }))).toBe('/talent');
  });

  it('gives visitors the visitor title and Join / Meet the community, with no post box', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderHome();
    expect(await screen.findByRole('heading', { level: 1, name: 'A home for independent storytellers.' }, W)).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: 'Request an invite' })) expect(hrefOf(link)).toBe('/join');
    expect(hrefOf(screen.getByRole('link', { name: 'Meet the community' }))).toBe('/members');
    expect(screen.queryByRole('button', { name: 'Share an Update' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /share a thought/i })).not.toBeInTheDocument();
  });

  it('shows Getting started with its three steps, unless the Super Admin hid it (moved from Discover, Dec 23, 2026)', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    const start = await screen.findByRole('region', { name: 'Getting started' }, W);
    expect(within(start).getAllByRole('link').map(hrefOf)).toEqual(['/members/maya-okafor', '/spaces', '/events']);
  });

  it('links the five tiles to their sections', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    const tiles = await screen.findByRole('navigation', { name: 'Sections' }, W);
    const links = within(tiles).getAllByRole('link');
    expect(links.map((a) => [a.textContent, hrefOf(a)])).toEqual([
      ['The LoungeJoin the conversation', '/spaces/lounge'],
      ['ProjectsBuild and crew up', '/projects'],
      ['EventsMeet, learn and screen', '/events'],
      ['Rough CutsShare work and get feedback', '/rough-cuts'],
      ['Indie Film LabWorkshops, challenges and real-world learning', '/lab'],
    ]);
  });

  it('hides a tile, and its card, when the Super Admin switches the module off', async () => {
    adminStore.setModule('events', false);
    adminStore.setModule('rough_cuts', false);
    useSession.setState({ accountId: 'member' });
    renderHome();
    const tiles = await screen.findByRole('navigation', { name: 'Sections' }, W);
    const names = within(tiles).getAllByRole('link').map((a) => hrefOf(a));
    expect(names).toEqual(['/spaces/lounge', '/projects', '/lab']);
    expect(screen.queryByRole('region', { name: 'Upcoming Events' })).not.toBeInTheDocument();
  });

  it('lists the next three upcoming events from the real calendar', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    const card = await screen.findByRole('region', { name: 'Upcoming Events' }, W);
    const titles = await within(card).findAllByRole('link', { name: /^(?!View All)/ }, W);
    // Each row is the date tile, the name, the place and the time, with no event picture (Joey, 2026-11-15).
    expect(titles.map((a) => [a.querySelector('.line-clamp-2')?.textContent, hrefOf(a)])).toEqual([
      ['Rough Cuts: Works-in-Progress Night', '/events/e2'],
      ['Self-Tape Clinic', '/events/e5'],
      ['Collective Mixer: Jersey City', '/events/e3'],
    ]);
    expect(within(titles[0]!).getByRole('img', { name: /^\w+day, / })).toBeInTheDocument();
    expect(card.querySelector('img')).toBeNull();
    expect(hrefOf(within(card).getByRole('link', { name: /View All/ }))).toBe('/events');
  });

  it('features real members only: never you, an AI guide or a deleted member', async () => {
    const maya = store.byHandle('maya-okafor')!;
    // Both would be picked first (open to collaborate, newest), so leaving them out shows the filter works.
    store.upsert({ ...maya, id: 'm-guide', handle: 'the-guide', displayName: 'Guide Bot', isAi: true, openToCollaborate: true, joinedYear: 2099 });
    store.upsert({ ...maya, id: 'm-gone', handle: 'gone-member', displayName: 'Gone Member', deletedAt: '2026-11-01T00:00:00Z', openToCollaborate: true, joinedYear: 2099 });
    useSession.setState({ accountId: 'member' });
    renderHome();
    const card = await screen.findByRole('region', { name: 'Featured Members' }, W);
    await waitFor(() => expect(within(card).getAllByRole('link', { name: /^(?!Discover More)/ })).toHaveLength(3), W);
    const handles = within(card).getAllByRole('link', { name: /^(?!Discover More)/ }).map((a) => hrefOf(a)!.replace('/members/', ''));
    for (const h of handles) {
      const m = store.byHandle(h);
      expect(m, h).toBeDefined();
      expect(m!.isAi || m!.deletedAt).toBeFalsy();
    }
    expect(handles).not.toContain('maya-okafor');
    expect(handles).not.toContain('the-guide');
    expect(handles).not.toContain('gone-member');
  });

  it('shows "Change photo" on Studio photos to the Super Admin only', async () => {
    useSession.setState({ accountId: 'admin' });
    renderHome();
    await screen.findByRole('heading', { level: 1, name: 'Welcome back, Joseph.' }, W);
    // Hero, five tiles and the Lab card.
    expect((await screen.findAllByRole('button', { name: /change photo/i }, W)).length).toBeGreaterThanOrEqual(7);
    expect(screen.getByRole('button', { name: /^Admin/ })).toBeInTheDocument();
  });

  it('shows no "Change photo" or Admin to a member', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    await screen.findByRole('heading', { level: 1, name: 'Welcome back, Maya.' }, W);
    expect(screen.queryByRole('button', { name: /change photo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Admin/ })).not.toBeInTheDocument();
  });

  it('offers only feed tabs the app has data for', async () => {
    useSession.setState({ accountId: 'member' });
    renderHome();
    const tabs = await screen.findByRole('tablist', { name: 'Feed' }, W);
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Community Feed', 'Projects', 'Opportunities']);
    expect(within(tabs).getByRole('tab', { name: 'Community Feed' })).toHaveAttribute('aria-selected', 'true');
  });

  it('posts through the composer from "Share an Update"', async () => {
    vi.useRealTimers(); // the editor and upload code want real timers
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Share an Update' }, W));
    const dialog = await screen.findByRole('dialog');
    await fillRich('What are you working on?', 'Hello from Studio Home', dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    expect(await screen.findByText('Hello from Studio Home', {}, W)).toBeInTheDocument();
  }, 15000);
});
