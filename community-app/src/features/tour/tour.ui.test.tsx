/** Guided tour (switch guided_tour) and link descriptions (switch link_hints) in the preview. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { getWelcomeFunnel } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';
import { activeStops, getTourState, HINT_IDS, pathSkipsTour, resetDemoTour, saveTourState } from '@/core/tour';
import { useTour } from './TourHost';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const maya = () => buildViewer('m-maya');

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoTour();
  useTour.setState({ open: false, index: 0 });
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('the stops', () => {
  it('six to eight stops; the feedback and points stops follow their switches', () => {
    expect(activeStops().map((s) => s.id)).toEqual(['welcome', 'feed', 'people', 'gather', 'messages', 'help']);
    adminStore.replaceModules({ report_bug: true, beta_builder_scorecard: true });
    expect(activeStops().map((s) => s.id)).toEqual(['welcome', 'feed', 'people', 'gather', 'messages', 'feedback', 'points', 'help']);
  });

  it('never starts by itself on the welcome steps or sign-in', () => {
    for (const p of ['/welcome', '/welcome/code-of-conduct', '/sign-in', '/code-of-conduct']) expect(pathSkipsTour(p)).toBe(true);
    for (const p of ['/', '/members', '/help']) expect(pathSkipsTour(p)).toBe(false);
  });

  it('every main menu destination has a description in every language', () => {
    for (const lang of ['en', 'es', 'fr', 'pt']) {
      const tour = JSON.parse(readFileSync(resolve(process.cwd(), `src/locales/${lang}/tour.json`), 'utf8'));
      for (const id of HINT_IDS) expect(tour.hints[id], `${lang} ${id}`).toBeTruthy();
    }
  });
});

describe('Guided tour', () => {
  it('off: nothing starts', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Welcome to the Collective' })).not.toBeInTheDocument();
  });

  it('on: starts by itself; Next and Back move and are saved; Skip ends it for good', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    const user = userEvent.setup();
    renderAt('/', 'member');
    const dialog = await screen.findByRole('dialog', { name: 'Welcome to the Collective' }, W);
    expect(within(dialog).getByText('Stop 1 of 6')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Welcome to the Collective' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('dialog', { name: 'The feed' }, W)).toBeInTheDocument();
    await waitFor(async () => expect((await getTourState(maya()))!.step).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to the Collective' }, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip the tour' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(async () => expect((await getTourState(maya()))!.skipped).toBe(true));
  });

  it('on: resumes where the member left off; Escape skips', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    await saveTourState(maya(), { step: 4 });
    const user = userEvent.setup();
    renderAt('/', 'member');
    expect(await screen.findByRole('dialog', { name: 'Messages' }, W)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await getTourState(maya()))!.skipped).toBe(true);
  });

  it('finishing counts in the welcome funnel; Help replays it from the start', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    await saveTourState(maya(), { step: 5 });
    const user = userEvent.setup();
    renderAt('/help', 'member');
    const last = await screen.findByRole('dialog', { name: 'Help and Settings' }, W);
    await user.click(within(last).getByRole('button', { name: 'Done' }));
    await waitFor(async () => expect((await getTourState(maya()))!.finished).toBe(true));
    expect((await getWelcomeFunnel(buildViewer('m-joseph')))!.funnel.finishedTour).toBe(1);
    await user.click(await screen.findByRole('button', { name: 'Replay the tour' }, W));
    expect(await screen.findByRole('dialog', { name: 'Welcome to the Collective' }, W)).toBeInTheDocument();
    await waitFor(async () => expect((await getTourState(maya()))!.finished).toBe(false));
  });

  it('Settings: turning the tour off stops it from starting', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    await saveTourState(maya(), { showTour: false });
    renderAt('/settings', 'member');
    const toggle = await screen.findByRole('switch', { name: 'Show the guided tour' }, W);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Take the tour, in the profile menu (TOUR-002)', () => {
  it('is there after the tour was skipped and turned off in Settings, and starts at the first stop', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    await saveTourState(maya(), { step: 3, skipped: true, showTour: false });
    const user = userEvent.setup();
    renderAt('/members', 'member');
    await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
    await user.click(await screen.findByRole('menuitem', { name: 'Take the tour' }, W));
    const dialog = await screen.findByRole('dialog', { name: 'Welcome to the Collective' }, W);
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Welcome to the Collective' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Skip the tour' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Account menu/ }));
    expect(await screen.findByRole('menuitem', { name: 'Take the tour' }, W)).toBeInTheDocument();
  });

  it('from a page the tour never shows on, it goes Home first', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    await saveTourState(maya(), { finished: true });
    const user = userEvent.setup();
    const router = renderAt('/terms', 'member');
    await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
    await user.click(await screen.findByRole('menuitem', { name: 'Take the tour' }, W));
    expect(await screen.findByRole('dialog', { name: 'Welcome to the Collective' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('is not there while the guided tour is switched off', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members', 'member');
    await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
    expect(await screen.findByRole('menuitem', { name: 'Help & Support' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Take the tour' })).not.toBeInTheDocument();
  });
});

describe('Link descriptions', () => {
  it('off: menu links have no description', { timeout: 20000 }, async () => {
    renderAt('/help', 'member');
    const links = await screen.findAllByRole('link', { name: 'Members' }, W);
    for (const link of links) {
      expect(link).not.toHaveAttribute('aria-describedby');
      expect(link).toHaveAttribute('data-tour', 'members');
    }
  });

  it('on: each menu link is described; pointing shows it; Settings turns it off', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ link_hints: true });
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const links = await screen.findAllByRole('link', { name: 'Members' }, W);
    for (const l of links) expect(l).toHaveAccessibleDescription('The member directory: search by craft and place.');
    const link = links[0]!;
    await user.hover(link);
    expect(await screen.findByRole('tooltip', undefined, W)).toHaveTextContent('The member directory: search by craft and place.');
    await user.unhover(link);
    await user.click(await screen.findByRole('switch', { name: 'Show link descriptions' }, W));
    await waitFor(() => { for (const l of screen.getAllByRole('link', { name: 'Members' })) expect(l).not.toHaveAttribute('aria-describedby'); });
    expect((await getTourState(maya()))!.showHints).toBe(false);
  });
});
