/** Help's Report a bug / Suggest a feature row shows only with bug_report_v2 or feature_suggestions on (stack review fix). */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };

function renderHelp() {
  useSession.setState({ accountId: 'member' });
  const view = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/help'] })} /></QueryClientProvider>);
  return view.container;
}

describe('Help page feedback buttons', () => {
  afterEach(() => adminStore.reset());

  it('both off: no button row and no tour link, even with the legacy report_bug on', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: false, feature_suggestions: false, guided_tour: false });
    const container = renderHelp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Help and support' }, W)).toBeInTheDocument();
    expect(container.querySelector('[data-tour="feedback-buttons"]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Suggest a feature' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tour/i })).not.toBeInTheDocument();
  });

  it('bug_report_v2 on: the Report a bug button shows, Suggest stays hidden', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true });
    const container = renderHelp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Help and support' }, W)).toBeInTheDocument();
    const row = container.querySelector('[data-tour="feedback-buttons"]') as HTMLElement;
    expect(within(row).getByRole('link', { name: 'Report a bug' })).toHaveAttribute('href', '/report-bug');
    expect(within(row).queryByRole('link', { name: 'Suggest a feature' })).not.toBeInTheDocument();
  });
});
