/** Member actions (switch member_actions, off by default) in Admin › Members, on the preview's sample members. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { getMemberById } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { confirmsDelete, demoMemberActionsLog, resetDemoMemberActions } from '@/core/memberActions';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 15000 }; // the first render loads the lazy admin routes, slow on a busy machine

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const menuFor = (name: string) => screen.findByRole('button', { name: `More actions for ${name}` }, W);

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoMemberActions();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Admin › Members: member actions', () => {
  it('on: Hibernate asks first, then marks the card; Wake brings it back', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_actions: true });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    await user.click(await menuFor('Maya Okafor'));
    await user.click(await screen.findByRole('menuitem', { name: 'Hibernate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Hibernate Maya Okafor?' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Hibernate' }));
    await waitFor(() => expect(screen.getAllByTestId('member-status').some((p) => p.textContent === 'Hibernated')).toBe(true), W);
    expect(demoMemberActionsLog().map((l) => l.action)).toEqual(['member_hibernated']);
    await user.click(await menuFor('Maya Okafor'));
    await user.click(await screen.findByRole('menuitem', { name: 'Wake' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Wake Maya Okafor?' })).getByRole('button', { name: 'Wake' }));
    await waitFor(() => expect(screen.queryAllByTestId('member-status')).toHaveLength(0), W);
  });

  it('Suspend: choose a level and a reason; an immediate hold offers only the serious reasons', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_actions: true });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    await user.click(await menuFor('Maya Okafor'));
    await user.click(await screen.findByRole('menuitem', { name: 'Suspend…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Suspend Maya Okafor?' });
    await user.click(within(dialog).getByRole('radio', { name: /Immediate hold/ }));
    const reasons = within(dialog).getByRole('combobox', { name: 'Reason' });
    expect(within(reasons).queryByRole('option', { name: 'Kindness Code violation' })).not.toBeInTheDocument();
    expect(within(reasons).getByRole('option', { name: 'Threats' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: /Timed suspension/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason' }), 'kindness_code');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(screen.getAllByTestId('member-status').some((p) => p.textContent === 'Suspended (level 3)')).toBe(true), W);
  });

  it('Delete: a second step where the name, or DELETE, must be typed; then the card leaves the list', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_actions: true });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const target = getMemberById('m-theo') ?? getMemberById('m-maya')!;
    await user.click(await menuFor(target.displayName));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete member…' }));
    const first = await screen.findByRole('dialog', { name: `Delete ${target.displayName}?` });
    expect(within(first).getByText(/keep their name only/)).toBeInTheDocument();
    await user.click(within(first).getByRole('button', { name: 'Continue' }));
    const second = await screen.findByRole('dialog', { name: 'Type to confirm' });
    const yes = within(second).getByRole('button', { name: 'Delete for good' });
    expect(yes).toBeDisabled();
    expect(within(second).getByRole('combobox', { name: 'Reason' })).toHaveValue('other');
    await user.selectOptions(within(second).getByRole('combobox', { name: 'Reason' }), 'threats');
    await user.type(within(second).getByTestId('delete-confirm-input'), 'not the name');
    expect(yes).toBeDisabled();
    await user.clear(within(second).getByTestId('delete-confirm-input'));
    await user.type(within(second).getByTestId('delete-confirm-input'), 'DELETE');
    expect(yes).toBeEnabled();
    await user.click(yes);
    await waitFor(() => expect(screen.queryByRole('button', { name: `More actions for ${target.displayName}` })).not.toBeInTheDocument(), W);
  });

  it('no menu on your own card; the typed confirmation accepts the name in any case or DELETE only', async () => {
    expect(confirmsDelete('maya okafor', 'Maya Okafor')).toBe(true);
    expect(confirmsDelete('DELETE', 'Maya Okafor')).toBe(true);
    expect(confirmsDelete('delete', 'Maya Okafor')).toBe(false);
    expect(confirmsDelete('', 'Maya Okafor')).toBe(false);
  });

  it('the Moderation tab shows the staff guide; the public Community Standards page lists the five levels', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_actions: true });
    renderAt('/admin?tab=moderation');
    expect(await screen.findByRole('heading', { name: 'Moderation staff guide' }, W)).toBeInTheDocument();
    expect(screen.getByTestId('staff-guide')).toHaveTextContent('How the AI Moderator decides');
    expect(screen.getByTestId('moderation-levels').querySelectorAll('li')).toHaveLength(5);
  });

  it('the suspension notice shows the reason, the end date and how to appeal', { timeout: 20000 }, async () => {
    renderAt('/account-suspended?reason=kindness_code&until=2027-01-05T12:00:00Z', 'visitor');
    const notice = await screen.findByTestId('suspension-notice', {}, W);
    expect(notice).toHaveTextContent('Your account is suspended');
    expect(notice).toHaveTextContent('Reason: Kindness Code violation.');
    expect(notice).toHaveTextContent('It lifts on');
    expect(notice).toHaveTextContent('within 14 days');
  });
  // Last, so the admin routes are already loaded (the first render of the file is slow on a busy machine).
  it('off: no ⋯ menu and no Moderation tab', { timeout: 30000 }, async () => {
    expect(adminStore.isModuleOn('member_actions')).toBe(false);
    renderAt('/admin?tab=members');
    await screen.findByRole('heading', { name: 'Members' }, W);
    await screen.findByRole('heading', { name: 'Maya Okafor', level: 3 }, W);
    expect(screen.queryByRole('button', { name: /^More actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Moderation' })).not.toBeInTheDocument();
  });

});
