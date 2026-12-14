/** Green Rooms (switch green_rooms) in the preview: hidden while off; grouped under Green Rooms; the join note; asking to join. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoGreenRooms } from '@/core/greenRooms';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const ROOM = 'Maya Okafor’s Green Room';
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
beforeEach(() => { adminStore.replaceModules({}); resetDemoGreenRooms(); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

describe('Green Rooms', () => {
  it('are hidden while the switch is off', { timeout: 20000 }, async () => {
    renderAt('/spaces', 'moderator');
    expect(await screen.findByRole('heading', { level: 1, name: 'Rooms' }, W)).toBeInTheDocument();
    expect(screen.queryByText(ROOM)).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Green Rooms' })).not.toBeInTheDocument();
  });

  it('are grouped under a Green Rooms type in Rooms', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    const user = userEvent.setup();
    renderAt('/spaces', 'moderator');
    expect(await screen.findByText(ROOM, undefined, W)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'Green Rooms');
    const list = screen.getByRole('region', { name: 'All Rooms' });
    await waitFor(() => expect(within(list).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([ROOM]), W);
  });

  it('show the classic Rooms page a Green Rooms filter', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    useLayoutStore.setState({ choice: 'classic' });
    const user = userEvent.setup();
    renderAt('/spaces', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'Green Rooms' }, W));
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toContain(ROOM), W);
    expect(screen.queryByRole('heading', { level: 2, name: 'Lounge' })).not.toBeInTheDocument();
  });

  it('tell a member added through the invite whose room it is and that they can leave', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    renderAt('/spaces/maya-okafor-s-green-room', 'applicant');
    expect(await screen.findByRole('heading', { level: 1, name: ROOM }, W)).toBeInTheDocument();
    expect(await screen.findByText('You’re in Maya Okafor’s Green Room. Maya Okafor invited you to the Collective, so you’ve been added to their Green Room. You can leave any time.', undefined, W)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Leave ${ROOM}` })).toBeInTheDocument();
  });

  it('let other members ask to join, and the host approve', { timeout: 40000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    const user = userEvent.setup();
    const view = renderAt('/spaces/maya-okafor-s-green-room', 'moderator');
    await user.click(await screen.findByRole('button', { name: `Ask to join ${ROOM}` }, W));
    expect(await screen.findByText('Request sent', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText(/invited you to the Collective, so you’ve been added/)).not.toBeInTheDocument();
    view.unmount();
    renderAt('/spaces/maya-okafor-s-green-room', 'member');
    expect(await screen.findByText('Your Green Room', undefined, W)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Let Sam Whitlock join' }, W));
    expect(await screen.findByText('No requests waiting.', undefined, W)).toBeInTheDocument();
  });
});
