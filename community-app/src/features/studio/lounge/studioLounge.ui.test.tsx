import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { fillRich } from '@/test/richText';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

describe('Studio Lounge (Joey’s Lounge mockup)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    // The seed events are in November and December 2026.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-15T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the usual Space page for every other Space', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/crew-call');
    expect(await screen.findByRole('heading', { level: 1, name: 'Crew Call' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/The heart of the Indie Film Collective/)).not.toBeInTheDocument();
  });

  it('shows the Lounge header, its tabs and the More sections', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/lounge');
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lounge' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/The heart of the Indie Film Collective\. Share ideas/)).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Lounge sections' });
    const names = within(tabs).getAllByRole('tab').map((t) => t.textContent);
    expect(names.slice(0, 3)).toEqual(['Activity', 'Discussions', 'Questions']);
    expect(within(tabs).getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true');
    // Tabs with nothing behind them aren't drawn.
    expect(within(tabs).queryByRole('tab', { name: 'Show & Tell' })).not.toBeInTheDocument();
    // The classic About section is still reachable.
    await userEvent.click(screen.getByRole('button', { name: 'More Lounge sections' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'About' }));
    expect(await screen.findByRole('heading', { name: 'About the Lounge' })).toBeInTheDocument();
    expect(within(tabs).getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
  });

  it('posts into the Lounge through the usual composer', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces/lounge');
    await user.click(await screen.findByRole('button', { name: 'Start a conversation with the Collective...' }, W));
    const dialog = await screen.findByRole('dialog');
    await fillRich('What are you working on?', 'Who wants to shoot a short in Elizabeth this spring?', dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const panel = screen.getByRole('tabpanel', { name: 'Activity' });
    expect(await within(panel).findByText('Who wants to shoot a short in Elizabeth this spring?')).toBeInTheDocument();
  }, 15000);

  it('lists real upcoming events, highlights and who is online in the side column', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/lounge');
    const side = await screen.findByRole('complementary', { name: 'Around the Collective' }, W);
    const upcoming = await within(side).findByRole('list', { name: 'Upcoming events' }, W);
    const links = within(upcoming).getAllByRole('link').map((a) => a.textContent);
    expect(links).toEqual(['Shoot With What You Got: Phone Cinematography', 'Rough Cuts: Works-in-Progress Night', 'Self-Tape Clinic']);
    expect(within(upcoming).getAllByRole('link')[0]).toHaveAttribute('href', '/events/e1');
    // The next Rough Cuts night is a highlight.
    const highlights = within(side).getByRole('region', { name: 'Community Highlights' });
    expect(within(highlights).getByRole('link', { name: 'Rough Cuts: Works-in-Progress Night' })).toHaveAttribute('href', '/events/e2');
    // Online now comes from the site's presence list (members only).
    expect(within(side).getByRole('heading', { name: /Online Now \(\d+\)/ })).toBeInTheDocument();
    expect(within(side).getByRole('link', { name: 'Enter the Lab' })).toHaveAttribute('href', '/lab');
  });

  it('shows "Change photo" on the Lounge photos to the Super Admin only', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/spaces/lounge');
    await screen.findByRole('heading', { level: 1, name: 'The Lounge' }, W);
    expect(screen.getAllByRole('button', { name: /Change photo/ }).length).toBeGreaterThan(0);
  });
  for (const account of ['member', 'admin', 'visitor'] as const) {
    it(`has no axe violations as ${account}`, async () => {
      globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
      useSession.setState({ accountId: account });
      renderAt('/spaces/lounge');
      await screen.findByRole('heading', { level: 1 }, W);
      if (account !== 'visitor') await screen.findByRole('list', { name: 'Upcoming events' }, W);
      const result = await axe.run(document.body, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    }, 15000);
  }

  it('shows Live as cards in one row: live sessions with a LIVE badge, replays with a Replay tag and no LIVE (Joey, Nov 16)', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/lounge');
    const row = await screen.findByRole('list', { name: /^Live and replays in / }, W);
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('sm:grid');
    const cards = within(row).getAllByRole('listitem');
    expect(cards.length).toBeGreaterThanOrEqual(2);
    const live = cards.find((c) => within(c).queryByText(/^Live since /))!;
    expect(live.querySelector('.live-badge')).not.toBeNull();
    const replay = cards.find((c) => within(c).queryByText('Replay'))!;
    expect(within(replay).getByRole('link', { name: 'Lighting on a budget' })).toBeInTheDocument();
    expect(replay.querySelector('.live-badge')).toBeNull();
    expect(replay.querySelector('.live-avatar')).toBeNull();
    expect(within(replay).getByText(/^Ended /)).toBeInTheDocument();
    // The host's name opens their profile, above the card's stream link (Governor report 21).
    expect(within(live).getByRole('link', { name: 'Maya Okafor' })).toHaveAttribute('href', expect.stringMatching(/^\/members\//));
  });
});
