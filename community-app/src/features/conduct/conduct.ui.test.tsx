/** The Code of Conduct gate (switch code_of_conduct) in the preview: off changes nothing; on, a member who hasn't agreed is sent to read and agree first, then back to where they were going; a few pages stay open; the Super Admin sees counts only. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { agreeToConduct, CONDUCT, getConductStatus, pathSkipsConduct, resetDemoConduct } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const MAYA = 'm-maya';

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoConduct();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Code of Conduct gate', () => {
  it('reads its version from the file', () => {
    expect(CONDUCT.version).toBe('1');
    expect(CONDUCT.source).toContain('The Dos');
  });

  it('keeps the agreement, the Code, policies, Settings and Help open; everything else is gated', () => {
    for (const p of ['/welcome/code-of-conduct', '/code-of-conduct', '/terms-of-service', '/settings', '/help', '/sign-in']) expect(pathSkipsConduct(p)).toBe(true);
    for (const p of ['/', '/members', '/events', '/messages', '/report-bug', '/welcome']) expect(pathSkipsConduct(p)).toBe(false);
  });

  it('starts off: a member who never agreed goes straight to the page they asked for', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('code_of_conduct')).toBe(false);
    const router = renderAt('/help', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/help');
    expect(screen.queryByRole('heading', { name: 'Before you begin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'The Collective Kindness Code' })).not.toBeInTheDocument();
  });

  it('on: a member who hasn’t agreed is sent to read it; Agree needs the tick; then back to where they were going', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const router = renderAt('/connections', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Before you begin' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome/code-of-conduct');
    expect(screen.getByText(/Treat every member with respect/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick the box');
    expect(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code and agree to follow it/ })).toHaveFocus();
    await user.click(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(router.state.location.pathname).toBe('/connections');
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: Help and the Code itself open without agreeing; the footer links the Code', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const router = renderAt('/code-of-conduct', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'The Collective Kindness Code' }, W)).toBeInTheDocument();
    expect(screen.getByText('The Indie Film Collective Code of Conduct')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/code-of-conduct');
    const footer = screen.getByRole('contentinfo', { name: /footer/i });
    expect(within(footer).getByRole('link', { name: 'The Collective Kindness Code' })).toHaveAttribute('href', '/code-of-conduct');
  });

  it('agreeing to a version that isn’t the current one is refused (a new version asks again)', async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const me = buildViewer(MAYA);
    const stale = await agreeToConduct(me, '0');
    expect(stale.ok).toBe(false);
    expect((await getConductStatus(me)).agreed).toBe(false);
    expect((await agreeToConduct(me, CONDUCT.version)).ok).toBe(true);
    expect((await getConductStatus(me)).agreed).toBe(true);
  });

  it('off: the Super Admin has no Welcome flow tab (its funnel is read only while the switch is on)', { timeout: 20000 }, async () => {
    renderAt('/admin?tab=welcome', 'admin');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Welcome flow' })).not.toBeInTheDocument();
    expect(screen.queryByText('Welcome flow')).not.toBeInTheDocument();
  });

  it('the Super Admin’s Welcome flow tab shows counts only', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    await agreeToConduct(buildViewer(MAYA), CONDUCT.version);
    renderAt('/admin?tab=welcome', 'admin');
    // The Super Admin hasn't agreed either, so they agree first, then land on the tab.
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Before you begin' }, W);
    await user.click(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    const region = await screen.findByRole('region', { name: 'Welcome flow' }, W);
    const steps = within(region).getByRole('list', { name: 'Welcome steps' });
    expect(within(steps).getByText('Agreed to the Kindness Code')).toBeInTheDocument();
    expect(within(region).getByRole('table')).toHaveTextContent('1 (current)');
    expect(within(region).queryByText(/Maya|@/)).not.toBeInTheDocument();
  });
});
