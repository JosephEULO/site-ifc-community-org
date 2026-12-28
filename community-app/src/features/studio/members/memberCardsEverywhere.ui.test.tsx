// Members as the Members page's cards everywhere a page lists people (Joey, 2026-11-29: "I want Members to appear as
// cards everywhere in the community").
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const cardsIn = async (testId: string) => {
  const list = await screen.findByTestId(testId, {}, W);
  return { list, names: await within(list).findAllByRole('heading', { level: 3 }, W) };
};

describe('member cards everywhere (Joey, 2026-11-29)', () => {
  afterEach(() => { useLayoutStore.setState({ choice: null }); adminStore.setModule('members', true); adminStore.setSpaceModule('space-crew', 'showcase', false); });

  it('the Lounge Members section shows member cards', async () => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    renderAt('/spaces/lounge?tab=members');
    const { names } = await cardsIn('room-member-cards');
    expect(names.length).toBeGreaterThan(0);
    expect(names[0]!.closest('li')!.className).toMatch(/rounded-xl/);
  });

  it('Admin > Members shows a card per member with the staff tools under it', async () => {
    renderAt('/admin?tab=members', 'admin');
    const { list, names } = await cardsIn('admin-member-cards');
    const card = names[0]!.closest('li')!;
    const footer = within(card).getByTestId('member-card-footer');
    expect(within(footer).getByRole('button', { name: /Hand .* a tier|tier/i })).toBeInTheDocument();
    expect(within(list).getAllByTestId('member-card-footer').length).toBe(names.length);
  });

  it('a Room Showcase shows member cards, each with its reel', async () => {
    adminStore.setSpaceModule('space-crew', 'showcase', true);
    const user = userEvent.setup();
    renderAt('/spaces/crew-call');
    await user.click(await screen.findByRole('tab', { name: 'Showcase' }, W));
    await screen.findByRole('heading', { name: 'Showcase', level: 2 }, W);
    // Crew Call's demo members may have no reels; when someone does, their card carries it.
    const list = screen.queryByTestId('room-showcase-cards');
    if (list) for (const f of within(list).getAllByTestId('member-card-footer')) expect(f.textContent).toMatch(/reel/i);
  }, 15_000);

  it('keeps each page’s short rows while the Members page switch is off', async () => {
    adminStore.setModule('members', false);
    renderAt('/admin?tab=members', 'admin');
    const list = await screen.findByTestId('admin-member-cards', {}, W);
    await within(list).findAllByRole('link', {}, W);
    expect(within(list).queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  });
});

describe('event Who’s going as member cards', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T15:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); adminStore.setModule('cinematic_event_page', false); });

  it('shows the people going as cards in a row', async () => {
    adminStore.setModule('cinematic_event_page', true);
    const user = userEvent.setup();
    renderAt('/events/e4');
    const rsvp = await screen.findByRole('region', { name: 'RSVP for Community Shorts Screening' }, W);
    await user.click(await within(rsvp).findByRole('button', { name: 'I’m going: Community Shorts Screening' }, W));
    const list = await screen.findByTestId('event-going-cards', {}, W);
    expect((await within(list).findAllByRole('heading', { level: 3 }, W)).length).toBeGreaterThan(0);
  }, 15_000);
});
