import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api';
import * as billing from '@/core/billing/mockBilling';

/** Generous waits: the Settings page loads lazily and is slow when the whole suite runs in parallel. */
const W = { timeout: 10000 };

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('Membership in Settings', () => {
  it('a free member starts a trial through the demo checkout, then manages it in the demo billing portal', { timeout: 30000 }, async () => {
    await billing.saveTierPlan(buildViewer('m-joseph'), 'storyteller', 7, null);
    useSession.setState({ accountId: 'applicant' }); // Theo: free
    const user = userEvent.setup();
    renderAt('/settings');
    expect(await screen.findByText('Free forever. Upgrade any time.', undefined, W)).toBeInTheDocument();
    expect(screen.getByText('7-day free trial')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Choose Collective+ Emerging' }));
    const dialog = await screen.findByRole('dialog', {}, W);
    await user.click(within(dialog).getByRole('button', { name: 'Continue to payment' }));
    expect(await within(dialog).findByText(/nothing is charged/, undefined, W)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Start free trial (demo)' }));
    expect(await screen.findByText(/Free trial until/, undefined, W)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Manage billing' }));
    const portal = await screen.findByRole('dialog', { name: 'Manage billing' }, W);
    await user.click(within(portal).getByRole('button', { name: 'Cancel at the end of the period' }));
    await user.click(within(portal).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText(/Cancelled. You keep Collective\+ Emerging until/, undefined, W)).toBeInTheDocument();
  });

  it('checks a discount code before checkout and says it skips the trial', { timeout: 30000 }, async () => {
    await billing.createDiscountCode(buildViewer('m-joseph'), { code: 'SPRING25', percentOff: 25 });
    useSession.setState({ accountId: 'applicant' });
    const user = userEvent.setup();
    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Choose Collective+ Talent' }, W));
    const dialog = await screen.findByRole('dialog', {}, W);
    await user.type(within(dialog).getByLabelText(/Discount code/), 'spring25');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByText(/25% off. A code skips the free trial./, undefined, W)).toBeInTheDocument();
  });
});

describe('Admin, Billing', () => {
  it('the Super Admin saves Stripe keys and sees only their last 4 characters; members don’t see the tab', { timeout: 30000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const view = renderAt('/admin?tab=billing');
    expect(await screen.findByRole('heading', { name: 'Stripe' }, W)).toBeInTheDocument();
    expect(within(await screen.findByTestId('stripe-status', {}, W)).getByText('Not connected')).toBeInTheDocument();
    const sk = 'sk_test_' + 'Abc123'.repeat(5) + 'QRST';
    await user.type(screen.getByLabelText(/Publishable key/), 'pk_test_abcdefghijkl');
    await user.type(screen.getByLabelText(/^Secret key/), sk);
    await user.type(screen.getByLabelText(/Webhook signing secret/), 'whsec_abcdefghijklmnop');
    expect(screen.getByLabelText(/^Secret key/)).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Save keys' }));
    const status = await screen.findByTestId('stripe-status', {}, W);
    expect(await within(status).findByText('Saved, ending …QRST', undefined, W)).toBeInTheDocument();
    expect(within(status).getByText('Test mode: no real charges')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(sk);
    // The box clears in the save's onSuccess, which can land a tick after the status shows the new key (flaky in CI on 17:07 UTC Nov 16).
    await waitFor(() => expect(screen.getByLabelText(/^Secret key/)).toHaveValue(''), W);
    view.unmount();

    useSession.setState({ accountId: 'member' });
    renderAt('/admin?tab=billing');
    expect(await screen.findByRole('heading', { name: 'Admins only' }, W)).toBeInTheDocument();
  });

  it('makes a discount code and an Ambassador, and changes a trial', { timeout: 30000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=billing');
    const codeForm = await screen.findByRole('form', { name: 'New discount code' }, W);
    await user.type(within(codeForm).getByLabelText('Code'), 'welcome');
    await user.type(within(codeForm).getByLabelText('Percent'), '20');
    await user.click(within(codeForm).getByRole('button', { name: 'Make code' }));
    expect(await screen.findByText('WELCOME', undefined, W)).toBeInTheDocument();
    expect(screen.getByText(/20% off · used 0/)).toBeInTheDocument();

    const ambForm = screen.getByRole('form', { name: 'Add an Ambassador' });
    await user.selectOptions(within(ambForm).getByLabelText('Member'), within(ambForm).getByRole('option', { name: /Sam Whitlock/ }));
    await user.click(within(ambForm).getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('button', { name: 'Remove Sam Whitlock from the Ambassador program' }, W)).toBeInTheDocument();

    const trials = screen.getAllByLabelText('Free trial');
    await user.selectOptions(trials[1]!, '14');
    await user.click(screen.getByRole('button', { name: 'Save the Collective+ Talent plan' }));
    expect((await billing.getTierPlans()).find((p) => p.tier === 'talent')?.trialDays).toBe(14);
  });
});
