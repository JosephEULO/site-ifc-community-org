/**
 * Green Rooms polish (Joey, 2026-12-14): the kind badge reads Green Room, not Application only; a room with no picture
 * gets the designed cover and the host's picture replaces it; the line under the name is "Everyone Maya brought into
 * the Collective" unless the host wrote their own; and a member added through the invite finds the notice in
 * Notifications in the preview, as the data service sends it.
 */
import { render, renderHook, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoGreenRooms } from '@/core/greenRooms';
import { useLayoutStore } from '@/core/layout';
import type { Space } from '@/core/types';
import { showsGreenRoomCover } from './GreenRoomCover';
import { firstName, useSpaceText } from './greenRoomText';
import { spaceKindLabel } from './SpacesPage';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const ROOM = 'Maya Okafor’s Green Room';
const ADDED = 'You’re in Maya Okafor’s Green Room. Maya Okafor invited you to the Collective, so you’ve been added to their Green Room. You can leave any time.';
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
const room = (over: Partial<Space> = {}): Space => ({
  id: 'green-room-m-x', slug: 'ana-lima-s-green-room', name: 'Ana Lima\'s Green Room', tagline: 'Green Room', description: '',
  visibility: 'application', accent: 'tungsten', memberCount: 1, moderatorIds: ['m-x'],
  cover: { from: '#2f5d46', to: '#0d0c0b', alt: '', angle: 135 }, greenRoom: { hostId: 'm-x', hostName: 'Ana Lima' }, ...over,
});
/** The kind badge, not the faint mark on the cover (which carries the same words). */
const badgeIn = (el: HTMLElement) => within(el).getAllByText('Green Room').filter((x) => !x.closest('[data-testid="green-room-cover"]'));
beforeEach(() => { adminStore.replaceModules({}); resetDemoGreenRooms(); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

describe('Green Rooms polish', () => {
  // First in the file: nothing has opened the Rooms yet, so only reading Notifications can make the notice.
  it('give the member added through the invite a notice in Notifications', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    renderAt('/notifications', 'applicant');
    expect(await screen.findByText(ADDED, undefined, W)).toBeInTheDocument();
    expect(screen.queryByText('You have a new notification')).not.toBeInTheDocument();
  });

  it('show no Green Room notice while the switch is off', { timeout: 20000 }, async () => {
    renderAt('/notifications', 'applicant');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByText(ADDED)).not.toBeInTheDocument();
  });

  it('label the room Green Room, with the designed cover and the new line under its name', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    renderAt('/spaces/maya-okafor-s-green-room', 'applicant');
    const heading = await screen.findByRole('heading', { level: 1, name: ROOM }, W);
    const header = heading.parentElement!;
    expect(badgeIn(header)).toHaveLength(1);
    expect(within(header).queryByText('Application only')).not.toBeInTheDocument();
    expect(within(header).getByText('Everyone Maya brought into the Collective')).toBeInTheDocument();
    expect(screen.getAllByTestId('green-room-cover').length).toBeGreaterThan(0);
  });

  it('label Green Room cards in Rooms, grid and classic', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ green_rooms: true });
    const view = renderAt('/spaces', 'moderator');
    const title = await screen.findByRole('link', { name: ROOM }, W);
    const card = title.closest('article')!;
    expect(badgeIn(card)).toHaveLength(1);
    expect(within(card).getByText('Everyone Maya brought into the Collective')).toBeInTheDocument();
    expect(within(card).getByTestId('green-room-cover')).toBeInTheDocument();
    view.unmount();
    useLayoutStore.setState({ choice: 'classic' });
    renderAt('/spaces', 'moderator');
    const h2 = await screen.findByRole('heading', { level: 2, name: ROOM }, W);
    const classic = h2.closest('div.flex-col')!.parentElement!;
    expect(badgeIn(classic)).toHaveLength(1);
    expect(within(classic).queryByText('Application only')).not.toBeInTheDocument();
  });

  it('keep Application only for other Rooms', () => {
    expect(spaceKindLabel(room()).text).toBe('Green Room');
    expect(spaceKindLabel(room({ greenRoom: undefined })).text).toBe('Application only');
  });

  it('show the designed cover only while the host has no picture of their own', () => {
    expect(showsGreenRoomCover(room())).toBe(true);
    expect(showsGreenRoomCover(room({ cover: { from: '#000', to: '#000', alt: 'Our crew', src: 'https://example.test/crew.jpg' } }))).toBe(false);
    expect(showsGreenRoomCover(room({ greenRoom: undefined }))).toBe(false);
  });

  it('keep a tagline the host wrote', () => {
    const { result } = renderHook(() => useSpaceText());
    expect(firstName('Ana Lima')).toBe('Ana');
    expect(result.current.tagline(room())).toBe('Everyone Ana brought into the Collective');
    expect(result.current.tagline(room({ tagline: 'Our late-night editing crew' }))).toBe('Our late-night editing crew');
    expect(result.current.tagline(room({ greenRoom: undefined }))).toBe('Green Room');
  });
});
