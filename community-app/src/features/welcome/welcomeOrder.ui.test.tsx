/**
 * WELCOME-001 (Dec 19, 2026): the welcome order is always the Kindness Code, then the required profile, then the guided
 * tour; the tour never shows on the join flow or a gate; the place banner, "Live now" and the language card step aside
 * during the gates and the tour; admin routes open for admins with an unfinished profile. Preview data, no backend.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { agreeToConduct, currentConduct, resetDemoConduct } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';
import { clearSamplePlaceForTests, resetDemoPlaces } from '@/core/location/mockLocation';
import { pathSkipsTour, resetDemoTour } from '@/core/tour';
import type { Member } from '@/core/types';
import { useTour } from '@/features/tour/TourHost';
import { adminRouteOpen } from './WelcomeGate';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const TOUR = { name: 'Welcome to the Collective' };
const KC = { name: 'The Collective Kindness Code' };
const ALL = { guided_tour: true, code_of_conduct: true, profile_required: true } as const;
const settle = () => act(() => new Promise((r) => setTimeout(r, 300)));

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const go = (router: ReturnType<typeof renderAt>, to: string) => act(async () => { await router.navigate(to); });

const saved = new Map<string, Member>();
const keep = (id: string) => { if (!saved.has(id)) saved.set(id, store.byId(id)!); return saved.get(id)!; };
beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoConduct();
  resetDemoTour();
  resetDemoPlaces();
  localStorage.clear();
  useTour.setState({ open: false, index: 0 });
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});
afterEach(() => { for (const m of saved.values()) store.upsert(m); saved.clear(); });

describe('the tour never shows on the join flow', () => {
  it('join, invite and sign-in pages are on the tour’s skip list', () => {
    for (const p of ['/join', '/accept-invite', '/auth/callback', '/sign-in', '/forgot-password', '/reset-password', '/welcome', '/welcome/code-of-conduct']) expect(pathSkipsTour(p), p).toBe(true);
    for (const p of ['/', '/spaces/lounge', '/help', '/admin']) expect(pathSkipsTour(p), p).toBe(false);
  });

  it('a member signed in while still on /join gets no tour, even with only guided_tour on', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    renderAt('/join', 'member');
    await settle(); await settle();
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();
  });

  it('with only guided_tour on, it still starts by itself on a normal page (as before)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ guided_tour: true });
    renderAt('/', 'member');
    expect(await screen.findByRole('dialog', TOUR, W)).toBeInTheDocument();
  });
});

describe('Kindness Code, then profile, then the tour', () => {
  it('the bug: signed in on /join, then the Kindness Code gate, then profile setup — no tour until all are done', { timeout: 40000 }, async () => {
    adminStore.replaceModules({ ...ALL });
    store.upsert({ ...keep('m-maya'), bio: '' });
    const router = renderAt('/join', 'member');
    await settle(); await settle();
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();

    // The join page sends them on; the Kindness Code pop-up comes first.
    await go(router, '/welcome');
    expect(await screen.findByRole('dialog', KC, W)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();

    // Agreed: the required profile is next, still no tour.
    await act(async () => { await agreeToConduct(buildViewer('m-maya'), currentConduct().version); });
    await go(router, '/spaces/lounge');
    expect(await screen.findByText('This step is required to join the community.', {}, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome');
    await settle(); await settle();
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();

    // Profile done: now the tour starts.
    await act(async () => { store.upsert(keep('m-maya')); useSession.getState().bumpStore(); });
    await go(router, '/spaces/lounge');
    expect(await screen.findByRole('dialog', TOUR, W)).toBeInTheDocument();
  });

  it('a tour already open is not drawn on a gate or the profile setup, and comes back after', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ guided_tour: true, profile_required: true });
    store.upsert({ ...keep('m-maya'), bio: '' });
    useTour.setState({ open: true, index: 0 });
    const router = renderAt('/welcome?step=bio', 'member');
    expect(await screen.findByText('This step is required to join the community.', {}, W)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();
    await act(async () => { store.upsert(keep('m-maya')); useSession.getState().bumpStore(); });
    await go(router, '/');
    expect(await screen.findByRole('dialog', TOUR, W)).toBeInTheDocument();
  });
});

describe('a quieter welcome screen', () => {
  it('during the required profile: no place banner, no "Live now", no language card', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ profile_required: true, member_location: true, languages: true });
    clearSamplePlaceForTests('m-maya');
    store.upsert({ ...keep('m-maya'), bio: '' });
    renderAt('/welcome?step=bio', 'member');
    expect(await screen.findByText('This step is required to join the community.', {}, W)).toBeInTheDocument();
    await settle(); await settle();
    expect(screen.queryByRole('region', { name: /where you.re based|location/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Where are you based\?/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Live now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Choose your language' })).not.toBeInTheDocument();
  });

  it('switches off: the same page shows the place banner and the language card as before', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ member_location: true, languages: true });
    clearSamplePlaceForTests('m-maya');
    store.upsert({ ...keep('m-maya'), bio: '' });
    renderAt('/welcome?step=bio', 'member');
    expect(await screen.findByText(/Where are you based\?/, {}, W)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Choose your language' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close the language card' })).not.toBeInTheDocument();
  });

  it('while the tour is on screen: no place banner, no "Live now"', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ guided_tour: true, member_location: true });
    clearSamplePlaceForTests('m-maya');
    renderAt('/', 'member');
    expect(await screen.findByRole('dialog', TOUR, W)).toBeInTheDocument();
    await settle();
    expect(screen.queryByText(/Where are you based\?/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Live now' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Skip the tour' }));
    expect(await screen.findByText(/Where are you based\?/, {}, W)).toBeInTheDocument();
  });

  it('the language card can be closed and stays closed after a reload', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ languages: true, guided_tour: true }); // the close button comes with the welcome flow
    const first = renderAt('/welcome', 'member');
    await userEvent.click(await screen.findByRole('button', { name: 'Close the language card' }, W));
    expect(screen.queryByRole('heading', { name: 'Choose your language' })).not.toBeInTheDocument();
    first.dispose();
    document.body.innerHTML = '';
    renderAt('/welcome', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('heading', { name: 'Choose your language' })).not.toBeInTheDocument();
  });
});

describe('admin routes and the member gates', () => {
  it('who may skip the gates where', () => {
    const admin = buildViewer('m-joseph');
    const mod = buildViewer('m-sam');
    const member = buildViewer('m-maya');
    expect(adminRouteOpen(admin, '/admin')).toBe(true);
    expect(adminRouteOpen(admin, '/admin/spaces')).toBe(true);
    expect(adminRouteOpen(admin, '/moderation')).toBe(true);
    expect(adminRouteOpen(admin, '/administrator')).toBe(false);
    expect(adminRouteOpen(admin, '/members')).toBe(false);
    expect(adminRouteOpen(mod, '/moderation')).toBe(true);
    expect(adminRouteOpen(mod, '/admin')).toBe(false);
    expect(adminRouteOpen(member, '/admin')).toBe(false);
    expect(adminRouteOpen(member, '/moderation')).toBe(false);
  });

  it('an admin with an unfinished profile who hasn’t agreed opens /admin; a member page still gates', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ ...ALL });
    store.upsert({ ...keep('m-joseph'), bio: '' });
    const router = renderAt('/admin', 'admin');
    await waitFor(() => expect(screen.queryByRole('status', { name: /checking/i })).not.toBeInTheDocument(), W);
    await settle();
    expect(router.state.location.pathname).toBe('/admin');
    expect(screen.queryByRole('dialog', TOUR)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', KC)).not.toBeInTheDocument();
    await go(router, '/members');
    expect(await screen.findByRole('dialog', KC, W)).toBeInTheDocument();
  });

  it('a member still gets the Kindness Code on /admin', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ ...ALL });
    renderAt('/admin', 'member');
    expect(await screen.findByRole('dialog', KC, W)).toBeInTheDocument();
  });
});
