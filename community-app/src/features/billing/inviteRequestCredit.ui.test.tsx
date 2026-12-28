/** Invite tracking's two counts (switch invite_request_credit): "Invited" and "Became members", on the member's own page and
 *  in Admin, Billing; hidden while the switch is off. */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api';
import { adminStore } from '@/core/api/adminStore';
import * as billing from '@/core/billing/mockBilling';

const W = { timeout: 10000 };
const renderAt = (path: string) =>
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);

/** Maya (the demo member) is an Ambassador; two cards came through her link, and no one has joined yet. */
async function setUp(on: boolean) {
  adminStore.setModule('onboarding', true);
  adminStore.setModule('invite_request_credit', on);
  expect((await billing.setAmbassador(buildViewer('m-joseph'), 'm-maya', true)).ok).toBe(true);
  billing.recordDemoInviteRequest('m-maya');
  billing.recordDemoInviteRequest('m-maya');
}

describe('invite tracking: Invited and Became members', () => {
  it('switch on: the member sees both counts, separately', { timeout: 30000 }, async () => {
    await setUp(true);
    useSession.setState({ accountId: 'member' });
    renderAt('/ambassador');
    const invited = await screen.findByTestId('ambassador-stat-invited', {}, W);
    expect(within(invited).getByText('Invited')).toBeInTheDocument();
    expect(within(invited).getByText('2')).toBeInTheDocument();
    const became = screen.getByTestId('ambassador-stat-becameMembers');
    expect(within(became).getByText('Became members')).toBeInTheDocument();
    expect(within(became).getByText('0')).toBeInTheDocument();
    expect(screen.queryByTestId('ambassador-stat-joined')).toBeNull();
    expect(screen.getByText(/people who sent the sign-up card through your link/)).toBeInTheDocument();
  });

  it('switch off: no Invited count; the page is as before', { timeout: 30000 }, async () => {
    await setUp(false);
    useSession.setState({ accountId: 'member' });
    renderAt('/ambassador');
    expect(await screen.findByTestId('ambassador-stat-joined', {}, W)).toBeInTheDocument();
    expect(screen.queryByTestId('ambassador-stat-invited')).toBeNull();
    expect(screen.queryByText('Became members')).toBeNull();
    expect(screen.queryByText('Invited')).toBeNull();
  });

  it('the Super Admin sees each inviter\'s two counts in Admin, Billing while on, and nothing while off', { timeout: 30000 }, async () => {
    await setUp(true);
    useSession.setState({ accountId: 'admin' });
    const view = renderAt('/admin?tab=billing');
    const heading = await screen.findByRole('heading', { name: 'Invites by member' }, W);
    const section = heading.closest('section')!;
    const row = within(section).getByText('Maya Okafor').closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Maya Okafor @' + (await import('@/core/api/store')).store.byId('m-maya')!.handle, '2', '0']);
    expect(section.textContent).not.toContain('@example');
    view.unmount();

    adminStore.setModule('invite_request_credit', false);
    renderAt('/admin?tab=billing');
    expect(await screen.findByRole('heading', { name: 'Ambassadors' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Invites by member' })).toBeNull();
  });
});
