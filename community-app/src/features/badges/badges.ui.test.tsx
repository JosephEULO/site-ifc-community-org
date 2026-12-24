/** Badges (Joey, Nov 17; file 68): private to the member, pinned ones on their profile for anyone. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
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
beforeEach(() => { localStorage.removeItem('ifc-badges-open'); adminStore.replaceModules({}); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

describe('badges', () => {
  it('are off until the Super Admin switches them on', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your badges' })).not.toBeInTheDocument();
  });

  it('show the member all their badges, privately, and put the ones they pin on their profile for others', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ badges: true });
    const user = userEvent.setup();
    const view = renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).getByText(/Only you see your badges/)).toBeInTheDocument();
    expect(within(card).getByText(/^\d+ of 8 earned$/)).toBeInTheDocument();
    // Badges still to earn say how.
    expect(within(card).getByText('Enter your first Challenge.')).toBeInTheDocument();
    const pin = within(card).getAllByRole('button', { name: /^Pin .+ to your profile$/ })[0]!;
    const badge = pin.getAttribute('aria-label')!.replace(/^Pin (.+) to your profile$/, '$1');
    await user.click(pin);
    expect(await within(card).findByRole('button', { name: `Take ${badge} off your profile` }, W)).toHaveAttribute('aria-pressed', 'true');
    view.unmount();

    // On their own profile: the badge they pinned, without the private card (it lives on Home).
    const own = renderAt('/members/maya-okafor', 'member');
    expect(within(await screen.findByRole('region', { name: 'Badges' }, W)).getByText(badge)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your badges' })).not.toBeInTheDocument();
    own.unmount();

    // Someone else sees the pinned badge, not the private card.
    renderAt('/members/maya-okafor', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W)).toBeInTheDocument();
    const others = await screen.findByRole('region', { name: 'Badges' }, W);
    expect(within(others).getByText(badge)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your badges' })).not.toBeInTheDocument();
  });

  it('can be unpinned', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ badges: true });
    const user = userEvent.setup();
    renderAt('/', 'member');
    const card = await openBadges();
    const pin = within(card).getAllByRole('button', { name: /^Pin .+ to your profile$/ })[0]!;
    const badge = pin.getAttribute('aria-label')!.replace(/^Pin (.+) to your profile$/, '$1');
    await user.click(pin);
    await user.click(await within(card).findByRole('button', { name: `Take ${badge} off your profile` }, W));
    expect(await within(card).findByRole('button', { name: `Pin ${badge} to your profile` }, W)).toHaveAttribute('aria-pressed', 'false');
  });

  it('fold shut and open, and remember it (owner, Dec 23, 2026)', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ badges: true });
    const first = renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).getByRole('heading', { name: 'Still to earn' })).toBeInTheDocument();
    first.unmount();
    renderAt('/', 'member');
    const again = await screen.findByRole('region', { name: 'Your badges' }, { timeout: 12000 });
    await userEvent.click(within(again).getByRole('button', { name: /^Your badges/, expanded: true }));
    expect(within(again).queryByRole('heading', { name: 'Still to earn' })).not.toBeInTheDocument();
  });
});

describe('the Luminary badge', () => {
  it('is off until its own switch is on, even with Badges and the SparkScore on', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ badges: true, member_score: true });
    renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).queryByText('Luminary')).not.toBeInTheDocument();
    expect(within(card).getByText(/^\d+ of 8 earned$/)).toBeInTheDocument();
  });

  it('shows in grey with how to earn it, and opens its pop-up', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ badges: true, member_score: true, luminary_badge: true });
    const user = userEvent.setup();
    renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).getByText(/^\d+ of 9 earned$/)).toBeInTheDocument();
    expect(within(card).getByText('Reach a SparkScore of 100.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'About the Luminary badge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Luminary' }, W);
    expect(within(dialog).getByText('You light the way for others.')).toBeInTheDocument();
    expect(within(dialog).getByText('Not earned yet')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Pin Luminary/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
  });

  it('needs the SparkScore on to show', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ badges: true, luminary_badge: true });
    renderAt('/', 'member');
    const card = await openBadges();
    expect(within(card).queryByText('Luminary')).not.toBeInTheDocument();
  });
});
