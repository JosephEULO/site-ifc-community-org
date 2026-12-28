/** Required profile (switch profile_required) in the preview: off changes nothing; on, a member missing a required part is sent to that setup step, which can't be skipped (the cover still can); filling it in lets them through. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, saveOnboardingStep } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { resetDemoConduct } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';
import { missingProfileSteps, profileComplete } from '@/core/profileRequired';
import type { Member } from '@/core/types';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const MAYA = 'm-maya';
let mayaBefore: Member;
beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoConduct();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  mayaBefore = store.byId(MAYA)!;
});
afterEach(() => { store.upsert(mayaBefore); });

describe('Required profile', () => {
  it('lists missing parts only while on; the cover never counts', () => {
    const bare = { ...mayaBefore, bio: '', roles: [], banner: { ...mayaBefore.banner, src: undefined } };
    expect(missingProfileSteps(bare)).toEqual([]);
    adminStore.replaceModules({ profile_required: true });
    expect(missingProfileSteps(bare)).toEqual(['roles', 'bio']);
    expect(missingProfileSteps(mayaBefore)).toEqual([]);
    expect(profileComplete(bare)).toBe(false);
  });

  it('off: a member missing a bio goes where they asked', { timeout: 20000 }, async () => {
    store.upsert({ ...mayaBefore, bio: '' });
    const router = renderAt('/help', 'member');
    await screen.findByRole('heading', { level: 1 }, W);
    expect(router.state.location.pathname).toBe('/help');
  });

  it('on: a member missing a bio is sent to the bio step, with no way to skip it', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ profile_required: true });
    store.upsert({ ...mayaBefore, bio: '' });
    const router = renderAt('/connections', 'member');
    expect(await screen.findByText('This step is required to join the community.', {}, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome');
    expect(router.state.location.search).toBe('?step=bio');
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument();
  });

  it('on: the cover step can still be skipped', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ profile_required: true });
    renderAt('/welcome?step=cover', 'member');
    expect(await screen.findByRole('button', { name: 'Skip for now' }, W)).toBeInTheDocument();
  });

  it('on: skipping a required step is refused; the cover is not', async () => {
    adminStore.replaceModules({ profile_required: true });
    useSession.setState({ accountId: 'member' });
    const me = buildViewer(MAYA);
    for (const step of ['photo', 'basics', 'roles', 'bio'] as const) {
      const r = await saveOnboardingStep(me, step, null);
      expect(r.ok).toBe(false);
    }
    expect((await saveOnboardingStep(me, 'cover', null)).ok).toBe(true);
  });

  it('on, with the Kindness Code on too: agreeing comes first, then the profile', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ profile_required: true, code_of_conduct: true });
    store.upsert({ ...mayaBefore, bio: '' });
    const router = renderAt('/connections', 'member');
    const dialog = await screen.findByRole('dialog', { name: 'The Collective Kindness Code' }, W);
    expect(router.state.location.pathname).toBe('/connections');
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'), W);
    expect(router.state.location.search).toBe('?step=bio');
  });
});
