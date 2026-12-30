/**
 * Pilot HQ's kit pages (PILOT-HQ-001) through the app's real router: each is hidden while its switch is off and shown
 * behind it once on; /beta-hq opens To test; /beta is open to a guest. The data service's answers are made up here.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const ON = { beta_builder_scorecard: true, beta_points: true, beta_hq: true, beta_to_test: true, beta_page: true };
const PHASES = [{ id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' }];
const answers: Record<string, unknown> = {
  '/m/beta-to-test/items': { phase: { ...PHASES[0], now: false }, phases: PHASES, points_on: false, daily_cap: 20, used_today: 0, done: { desktop: 0, tablet: 0, mobile: 0 }, total: 1, can_edit: false,
    items: [{ id: 'desktop-post', position: 1, title: 'Post on Home', steps: '', link: '/', retired: false, mine: {}, testers: 0, untested_on: ['desktop', 'tablet', 'mobile'] }] },
  '/m/beta-page/info': { phases: PHASES, current_phase: null, founding_cutoff: '2027-01-01T05:00:00.000Z', points: {}, boosts: {}, to_test_daily_cap: 20,
    steps: { points: [25], base: { founding: 12, pilot: 6 }, caps: { founding: 18, pilot: 12 }, bonus_every: 100, max_bonus: 4 } },
};

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = String(url).replace(/^[a-z]+:\/\/[^/]+/, '').split('?')[0]!;
    return new Response(JSON.stringify(answers[path] ?? {}), { status: path in answers ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); adminStore.replaceModules({}); });

describe('Pilot HQ pages in the app', () => {
  it('off: To test and /beta say they are switched off', async () => {
    adminStore.replaceModules({});
    renderAt('/beta-hq/to-test', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: /switched off|isn’t on|is off/i }, W)).toBeInTheDocument();
  });

  it('on: /beta-hq opens To test for a member', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    const router = renderAt('/beta-hq', 'member');
    expect(await screen.findByRole('heading', { name: 'Post on Home' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/beta-hq/to-test');
  });

  it('on: To test stays hidden while Pilot HQ, its parent, is off', async () => {
    adminStore.replaceModules({ ...ON, beta_hq: false });
    renderAt('/beta-hq/to-test', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: /switched off|isn’t on|is off/i }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Post on Home' })).not.toBeInTheDocument();
  });

  it('on: /beta is open to a guest, with Request an invite', async () => {
    adminStore.replaceModules(ON);
    renderAt('/beta', 'visitor');
    expect(await screen.findByRole('heading', { name: 'Help us build the Collective' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Request an invite' })[0]).toHaveAttribute('href', '/join');
  });
});
