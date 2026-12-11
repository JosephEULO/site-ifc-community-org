import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoFiscal } from '@/core/fiscal';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 5000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
beforeEach(() => { resetDemoFiscal(); adminStore.replaceModules({}); });

describe('Fiscal Sponsorship (Joey, 2026-11-16: built switched off)', () => {
  it('starts off: members find nothing, not even in the menu; the Super Admin sees it with a note', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('fiscal_sponsorship')).toBe(false);
    renderAt('/fiscal-sponsorship', 'member');
    expect(await screen.findByRole('heading', { name: 'This page isn’t available' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Fiscal Sponsorship/ })).not.toBeInTheDocument();
  });

  it('the Super Admin sees it while off, with the off note', { timeout: 20000 }, async () => {
    renderAt('/fiscal-sponsorship', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Fiscal Sponsorship' }, W)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see it while you set it up/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Settings/ }, W)).toBeInTheDocument();
  });

  it('switched on: a member applies; the team approves; the page shows a closed donate box', { timeout: 30000 }, async () => {
    adminStore.setModule('fiscal_sponsorship', true);
    const user = userEvent.setup();
    renderAt('/fiscal-sponsorship/apply', 'lab');
    await user.type(await screen.findByLabelText('Project title', undefined, W), 'Harbor Lights');
    await user.type(screen.getByLabelText(/Logline/), 'A tugboat captain films her last season on the river.');
    await user.type(screen.getByLabelText(/Total budget/), '18000');
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText('Please confirm all three statements.')).toBeInTheDocument();
    for (const box of screen.getAllByRole('checkbox')) await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    const mine = await screen.findByRole('region', { name: 'My applications' }, W);
    expect((await within(mine).findAllByText('Harbor Lights', undefined, W)).length).toBeGreaterThan(0);
    expect(within(mine).getByText(/Waiting for review/)).toBeInTheDocument();
  });

  it('switched on: the team approves an application and its page goes up', { timeout: 30000 }, async () => {
    adminStore.setModule('fiscal_sponsorship', true);
    const user = userEvent.setup();
    renderAt('/fiscal-sponsorship', 'moderator');
    const review = await screen.findByRole('region', { name: /Applications to review/ }, W);
    await user.click(await within(review).findByRole('button', { name: /Approve.*The Answering Machine/ }, W));
    await waitFor(() => expect(screen.getByRole('link', { name: 'The Answering Machine' })).toBeInTheDocument(), W);
    await user.click(screen.getByRole('link', { name: 'The Answering Machine' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'The Answering Machine' }, W)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Donate/ })).toBeDisabled();
    expect(screen.getByText(/Donations open once the Collective’s nonprofit status is approved/)).toBeInTheDocument();
  });
});
