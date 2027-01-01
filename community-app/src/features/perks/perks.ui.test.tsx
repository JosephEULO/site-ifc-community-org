import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoPerks } from '@/core/perks';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 5000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
beforeEach(() => { resetDemoPerks(); adminStore.replaceModules({}); });

describe('Member perks (Builder 3, 2026-11-16)', () => {
  it('members see perks with their codes and links', { timeout: 20000 }, async () => {
    renderAt('/perks', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Member perks' }, W)).toBeInTheDocument();
    const lens = (await screen.findByRole('heading', { name: '15% off weekend rentals' }, W)).closest('article')!;
    expect(within(lens).getByLabelText('Code tifc15')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Get the perk: Members-only screening night/ })).toHaveAttribute('href', 'https://example.com/screening');
    expect(screen.queryByRole('button', { name: 'Add a perk' })).not.toBeInTheDocument();
  });

  it('visitors are asked to sign in', { timeout: 20000 }, async () => {
    renderAt('/perks', 'visitor');
    expect(await screen.findByRole('heading', { name: 'Sign in to see member perks' }, W)).toBeInTheDocument();
  });

  it('the team adds a perk; one with no code or link is refused', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    renderAt('/perks', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'Add a perk' }, W));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Half-price color session');
    await user.type(within(dialog).getByLabelText('Business or partner'), 'Grade House');
    await user.click(within(dialog).getByRole('button', { name: 'Add perk' }));
    expect(await within(dialog).findByText('Add a code, a link, or both.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Code'), 'GRADE50');
    await user.click(within(dialog).getByRole('button', { name: 'Add perk' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    expect(await screen.findByRole('heading', { name: 'Half-price color session' }, W)).toBeInTheDocument();
    expect(screen.getByLabelText('Code GRADE50')).toBeInTheDocument();
  });

  it('switched off: members find nothing, not even in the menu; the Super Admin sees it with a note', { timeout: 20000 }, async () => {
    adminStore.setModule('member_perks', false);
    renderAt('/perks', 'member');
    expect(await screen.findByRole('heading', { name: 'This page isn’t available' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Member perks/ })).not.toBeInTheDocument();
  });

  it('switched off: the Super Admin still sees it, with the off note', { timeout: 20000 }, async () => {
    adminStore.setModule('member_perks', false);
    renderAt('/perks', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Member perks' }, W)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see them while you set them up/)).toBeInTheDocument();
  });
});
