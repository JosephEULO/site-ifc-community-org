import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { savedPostIds } from '@/core/community/mockCommunity';
import { buildViewer } from '@/core/api/mockApi';
import { toggleSavedMember } from '@/core/directory/mockDirectory';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Actors & Crew', () => {
  it('a Filmmaker searches the Actors and Crew tabs and gets in touch through the Collective', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa, Filmmaker tier
    const user = userEvent.setup();
    renderAt('/talent');
    expect(await screen.findByRole('heading', { name: 'Actors & Crew', level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Theo Marsh' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Luis Ferreira' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Crew' }));
    expect(await screen.findByRole('link', { name: 'Luis Ferreira' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Get in touch with Luis Ferreira' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Project'), 'Tráfico');
    await user.type(within(dialog).getByLabelText('Message'), 'Night exteriors in Elizabeth, three days in May.');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText(/Sent\. Luis Ferreira sees it/)).toBeInTheDocument();
  });

  it('a Talent member can edit their listing but not search', async () => {
    useSession.setState({ accountId: 'member' }); // Maya, Talent tier
    renderAt('/talent');
    expect(await screen.findByRole('heading', { name: 'Searching Actors & Crew is part of Collective+ Creator' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit my listing' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Actors' })).not.toBeInTheDocument();
  });
});

describe('events, search and saved posts', () => {
  // The sample events are fixed dates, so this test pins the clock (only Date, so timers and typing still run) to a day
  // when the first sample event is still open for RSVPs. Without it the test starts failing once that event passes.
  afterEach(() => { vi.useRealTimers(); });

  it('RSVP to an event, see it counted, and cancel', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T09:00:00Z') });
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/events');
    const going = await screen.findAllByRole('button', { name: /^Going:/ });
    await user.click(going[0]!);
    expect(await screen.findByText('You’re going')).toBeInTheDocument();
    expect(screen.getAllByText(/of 12 places taken/)[0]).toHaveTextContent('3 of 12 places taken');
    await user.click(screen.getByRole('button', { name: /^Cancel RSVP/ }));
    expect(await screen.findByText('RSVP cancelled.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Add to calendar/ }).length).toBeGreaterThan(0);
  });

  it('search shows posts and events the member can see', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/search?q=lens');
    expect(await screen.findByText(/results? for “lens”/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Events' })).toBeInTheDocument();
  });

  it('Save under a post puts it in Saved posts', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/posts/p5');
    await screen.findByText(/Fitting day/);
    await user.click(await screen.findByRole('button', { name: 'Save post' }));
    await screen.findByRole('button', { name: 'Saved post' });
    expect(await savedPostIds(buildViewer('m-maya'))).toEqual(['p5']);
  });
  it('Saved items shows saved members as member cards with role and city; the photo opens the profile', async () => {
    useSession.setState({ accountId: 'member' });
    await toggleSavedMember(buildViewer('m-maya'), 'm-theo');
    const user = userEvent.setup();
    const router = renderAt('/saved');
    const section = await screen.findByRole('region', { name: /Saved members/ }, { timeout: 5000 });
    const cards = within(section).getByTestId('saved-member-cards');
    expect(within(cards).getByRole('heading', { level: 3, name: 'Theo Marsh' })).toBeInTheDocument();
    expect(within(cards).getByText(/Philadelphia, PA/)).toBeInTheDocument();
    expect(within(cards).getByText(/Actor/)).toBeInTheDocument();
    await user.click(cards.querySelector('a[href="/members/theo-marsh"]')!);
    expect(router.state.location.pathname).toBe('/members/theo-marsh');
  });
});

describe('discussions, the library and Discover', () => {
  it('starts a discussion in a Room and lists it', async () => {
    useSession.setState({ accountId: 'moderator' });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call?tab=discussions');
    await user.click(await screen.findByRole('button', { name: 'Start a discussion' }));
    const form = screen.getByRole('form', { name: 'Start a discussion' });
    await user.type(within(form).getByLabelText('Title'), 'Best budget wireless lavs?');
    const editor = within(form).getByRole('textbox', { name: 'What you’d like to talk about' });
    editor.focus();
    await user.type(editor, 'Looking for something under $200 for a doc.', { skipClick: true });
    await user.click(within(form).getByRole('button', { name: 'Start discussion' }));
    expect(await screen.findByRole('link', { name: 'Best budget wireless lavs?' })).toBeInTheDocument();
  });

  it('the library shows locked titles below Storyteller, and the team can add one', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/resources');
    expect(await screen.findByRole('heading', { name: 'Sweat Equity Agreement' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a resource' })).toBeInTheDocument();
  });

  it('staff edit and remove a resource; members only browse (Joey, 2026-11-15)', async () => {
    useSession.setState({ accountId: 'moderator' });
    const user = userEvent.setup();
    renderAt('/resources');
    await screen.findByRole('heading', { name: 'One-day call sheet' });
    expect(screen.getAllByRole('button', { name: /^(Add|Change) picture/ }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Edit One-day call sheet' }));
    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Call sheet for small crews');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Call sheet for small crews' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Location release' }));
    const d2 = await screen.findByRole('dialog');
    await user.click(within(d2).getByRole('button', { name: 'Remove resource' }));
    await user.click(within(d2).getByRole('button', { name: 'Yes, remove' }));
    await screen.findByRole('heading', { name: 'Call sheet for small crews' });
    expect(screen.queryByRole('heading', { name: 'Location release' })).not.toBeInTheDocument();
  });

  it('members browse the library without staff controls', async () => {
    useSession.setState({ accountId: 'lab' });
    renderAt('/resources');
    await screen.findByRole('heading', { name: 'Sweat Equity Agreement' });
    expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /(Add|Change) picture/ })).not.toBeInTheDocument();
  });

  it('Discover shows its sections, and the Super Admin can rearrange them', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/discover');
    expect(await screen.findByRole('heading', { name: 'Members near you' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change sections' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('switch', { name: 'Show Members near you' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save sections' }));
    await screen.findByRole('heading', { name: 'Upcoming events and workshops' });
    expect(screen.queryByRole('heading', { name: 'Members near you' })).not.toBeInTheDocument();
  });
});
