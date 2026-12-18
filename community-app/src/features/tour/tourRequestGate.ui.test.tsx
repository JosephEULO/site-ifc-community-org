/** The tour's state is read from the server only while guided_tour or link_hints is on (stack review fix). */
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getTourState = vi.fn(async () => ({ step: 0, finished: false, skipped: false, showTour: true, showHints: true }));
vi.mock('@/core/tour', async (original) => ({ ...(await original<typeof import('@/core/tour')>()), getTourState: (...args: unknown[]) => getTourState(...(args as [])) }));

const { routes } = await import('@/app/router');
const { adminStore } = await import('@/core/api/adminStore');
const { useSession } = await import('@/core/auth/session');

function renderAt(path: string) {
  useSession.setState({ accountId: 'member' });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}

describe('tour state request', () => {
  beforeEach(() => getTourState.mockClear());
  afterEach(() => adminStore.reset());

  it('with guided_tour and link_hints off, the home page, menu and Settings never ask for it', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ guided_tour: false, link_hints: false });
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 }, { timeout: 8000 })).toBeInTheDocument();
    renderAt('/settings');
    expect(await screen.findAllByRole('heading', { level: 1 }, { timeout: 8000 })).not.toHaveLength(0);
    expect(getTourState).not.toHaveBeenCalled();
  });

  it('with link_hints on, it is read', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ link_hints: true });
    renderAt('/');
    await waitFor(() => expect(getTourState).toHaveBeenCalled(), { timeout: 8000 });
  });
});
