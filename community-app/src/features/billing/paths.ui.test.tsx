import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api';
import { adminStore } from '@/core/api/adminStore';
import * as billing from '@/core/billing/mockBilling';
import { extrasFor, tierFor } from '@/core/membership/tiers';
import { levelAllows } from '@/core/membership/levels';

/** PLUS-002 (owner, Dec 22, 2026): "Choose a path", Collective+ Talent & Creator at $39.99, Studio not available yet. */
const W = { timeout: 10000 };

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

const card = (name: string) => screen.getByText(name, { selector: 'span' }).closest('li')!;

afterEach(() => { adminStore.replaceModules({ collective_plus: false }); });

describe('Settings › Membership: Choose a path', () => {
  it('says "Choose a path", lists the owner’s prices, and shows Studio as Coming soon with no pay button', { timeout: 30000 }, async () => {
    useSession.setState({ accountId: 'applicant' }); // Theo: free
    renderAt('/settings');
    expect(await screen.findByText('Choose a path', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText(/Choose a paid plan|^Upgrade$/)).not.toBeInTheDocument();
    expect(within(card('Collective+ Emerging')).getByText('$9.99/mo')).toBeInTheDocument();
    expect(within(card('Collective+ Talent')).getByText('$19.99/mo')).toBeInTheDocument();
    expect(within(card('Collective+ Creator')).getByText('$29.99/mo')).toBeInTheDocument();
    const studio = screen.getByTestId('path-studio-soon');
    expect(within(studio).getByText('Coming soon')).toBeInTheDocument();
    expect(within(studio).getByText('Not available yet.')).toBeInTheDocument();
    expect(within(studio).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Choose Studio' })).not.toBeInTheDocument();
    // Talent & Creator is offered only while Collective+ levels is on.
    expect(screen.queryByText('Collective+ Talent & Creator', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('offers Collective+ Talent & Creator at $39.99 while Collective+ levels is on; paying for it gives Creator with Talent', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ collective_plus: true });
    useSession.setState({ accountId: 'applicant' });
    const user = userEvent.setup();
    renderAt('/settings');
    await screen.findByText('Choose a path', undefined, W);
    expect(within(card('Collective+ Talent & Creator')).getByText('$39.99/mo')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Choose Collective+ Talent & Creator' }));
    const dialog = await screen.findByRole('dialog', {}, W);
    await user.click(within(dialog).getByRole('button', { name: 'Continue to payment' }));
    await user.click(await within(dialog).findByRole('button', { name: /\(demo\)$/ }, W));
    expect(await screen.findByText('Collective+ Talent & Creator', { selector: 'p' }, W)).toBeInTheDocument();
    expect(tierFor('m-theo').id).toBe('filmmaker');
    expect(extrasFor('m-theo')).toEqual(['talent']);
    // A module set to Collective+ Talent only lets them in because Talent is added.
    expect(levelAllows({ kind: 'pick', tiers: ['talent'], below: 'locked' }, ['filmmaker', ...extrasFor('m-theo')], true)).toBe(true);
  });
});

describe('Checkout refuses what can’t be chosen', () => {
  it('refuses Studio, and refuses Talent & Creator while Collective+ levels is off', async () => {
    const theo = buildViewer('m-theo');
    const studio = await billing.getCheckoutPlan(theo, 'studio');
    expect(studio).toEqual({ ok: false, errors: [billing.STUDIO_NOT_AVAILABLE] });
    expect(await billing.completeDemoCheckout(theo, 'studio')).toMatchObject({ ok: false });
    expect(await billing.getCheckoutPlan(theo, 'talent_creator')).toEqual({ ok: false, errors: [billing.TALENT_CREATOR_NEEDS_PLUS] });
    adminStore.replaceModules({ collective_plus: true });
    const tc = await billing.getCheckoutPlan(theo, 'talent_creator');
    expect(tc.ok && tc.value).toMatchObject({ tier: 'talent_creator', priceCents: 3999 });
  });

  it('lists the paths cheapest first with Talent & Creator between Creator and Studio', async () => {
    const plans = await billing.getTierPlans();
    expect(plans.map((p) => [p.tier, p.priceCents])).toEqual([
      ['storyteller', 999], ['talent', 1999], ['filmmaker', 2999], ['talent_creator', 3999], ['studio', 4999],
    ]);
  });

  it('keeps a member the Super Admin set to Studio on Studio', async () => {
    expect(tierFor('m-joseph').id).toBe('studio');
    const s = await billing.getBillingSummary(buildViewer('m-joseph'));
    expect(s?.tier).toBe('studio');
  });
});
