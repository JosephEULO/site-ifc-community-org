/** Collective Fellow badges (switch collective_fellow) in the preview: hidden while off, grey with how to earn until then, earned, and their pop-up. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoBadges } from '@/core/badges';
import { recordDemoReferral, resetDemoBilling } from '@/core/billing/mockBilling';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
/** Your badges is on Home and starts shut. */
async function openBadges() {
  const card = await screen.findByRole('region', { name: 'Your badges' }, { timeout: 12000 });
  await userEvent.click(within(card).getByRole('button', { name: /^Your badges/, expanded: false }));
  return card;
}
beforeEach(() => { localStorage.removeItem('ifc-badges-open'); adminStore.replaceModules({}); resetDemoBadges(); resetDemoBilling(); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

describe('Collective Fellow badges', () => {
  it('are hidden while their switch is off, even with Badges on', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ badges: true });
    renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).queryByText('Usher')).not.toBeInTheDocument();
    expect(within(card).queryByText('Collective Fellow I')).not.toBeInTheDocument();
    expect(within(card).getByText(/^\d+ of 8 earned$/)).toBeInTheDocument();
  });

  it('show in grey with how to earn them until earned', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ badges: true, collective_fellow: true });
    renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).getByText(/^\d+ of 13 earned$/)).toBeInTheDocument();
    expect(within(card).getByText('Have 10 people send the sign-up card through your invite link.')).toBeInTheDocument();
    expect(within(card).getByText('Bring in 5 people who become members through your invite link.')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Pin Collective Fellow I to your profile' })).not.toBeInTheDocument();
  });

  it('are earned at 5 people who became members, and open a pop-up', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ badges: true, collective_fellow: true });
    for (const id of ['m-theo', 'm-rosa', 'm-sam', 'm-amara', 'm-dev']) recordDemoReferral('m-maya', id);
    const user = userEvent.setup();
    renderAt('/', 'member');
    const card = await openBadges();
    expect(await within(card).findByRole('button', { name: 'Pin Collective Fellow I to your profile' }, W)).toBeInTheDocument();
    expect(within(card).getByText('Bring in 10 people who become members through your invite link.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Collective Fellow I' }));
    const dialog = await screen.findByRole('dialog', { name: 'Collective Fellow I' }, W);
    expect(within(dialog).getByText(/^For growing the Collective/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^Earned /)).toBeInTheDocument();
  });
});
