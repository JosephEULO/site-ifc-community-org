import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { communityStore } from '@/core/api/communityStore';
import { useSession } from '@/core/auth/session';

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const bump = () => act(() => { useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 })); });
const seed = () => communityStore.addNotification({ memberId: 'm-maya', kind: 'invite_accepted', actorId: 'm-jordan', detail: 'x' } as never);

describe('Delete notifications (delete_notifications_messages, Joey 2026-11-28)', () => {
  afterEach(() => {
    adminStore.setModule('delete_notifications_messages', false);
    communityStore.reset();
    vi.restoreAllMocks();
  });

  it('starts off: no Delete buttons and no Clear all', async () => {
    seed(); bump();
    renderAt('/notifications');
    const list = await screen.findByRole('list', { name: 'All notifications' }, { timeout: 4000 });
    expect(within(list).queryByRole('button', { name: /^Delete notification/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });

  it('switched on: deletes one after the confirm step, and Clear all empties the list', { timeout: 20000 }, async () => {
    adminStore.setModule('delete_notifications_messages', true);
    seed(); seed(); bump();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    renderAt('/notifications');
    const list = await screen.findByRole('list', { name: 'All notifications' }, { timeout: 4000 });
    const count = within(list).getAllByRole('listitem').length;
    // Saying no at the confirm step keeps it.
    await user.click(within(list).getAllByRole('button', { name: /^Delete notification/ })[0]!);
    expect(confirm).toHaveBeenCalledWith('Delete this notification?');
    expect(within(list).getAllByRole('listitem')).toHaveLength(count);
    confirm.mockReturnValue(true);
    await user.click(within(list).getAllByRole('button', { name: /^Delete notification/ })[0]!);
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'All notifications' })).getAllByRole('listitem')).toHaveLength(count - 1), { timeout: 4000 });
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(confirm).toHaveBeenLastCalledWith('Clear all your notifications? This can’t be undone.');
    expect(await screen.findByText('Nothing yet', {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
