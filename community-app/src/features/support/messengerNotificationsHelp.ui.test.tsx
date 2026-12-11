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
import { useSettingsStore } from '@/core/settings/settingsStore';
import { useChatDock } from '@/features/support/ChatDock';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const bump = () => act(() => { useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 })); });
const openDock = async () => {
  await screen.findByRole('button', { name: /Open chats/ }, { timeout: 4000 });
  act(() => { useChatDock.getState().openDock(); });
  return screen.findByRole('tablist');
};

describe('Notifications and Help in the chat window (messenger_notifications_help, Joey 2026-11-28)', () => {
  afterEach(() => {
    adminStore.setModule('messenger_notifications_help', false);
    communityStore.reset();
    useSettingsStore.getState().reset();
    act(() => { useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); });
  });

  it('starts off: the chat window keeps its old tabs', async () => {
    expect(adminStore.isModuleOn('messenger_notifications_help')).toBe(false);
    renderAt('/');
    const tabs = await openDock();
    expect(within(tabs).getByRole('tab', { name: /Support/ })).toBeInTheDocument();
    expect(within(tabs).queryByRole('tab', { name: /Notifications/ })).toBeNull();
    expect(within(tabs).queryByRole('tab', { name: /^Help/ })).toBeNull();
  });

  it('switched on: the Notifications tab lists the same notifications as the page and marks them read', { timeout: 20000 }, async () => {
    adminStore.setModule('messenger_notifications_help', true);
    // The demo store starts empty: give Maya one unread notification (code check M1).
    communityStore.addNotification({ memberId: 'm-maya', kind: 'invite_accepted', actorId: 'm-jordan', detail: 'x' } as never);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const tabs = await openDock();
    await user.click(within(tabs).getByRole('tab', { name: /Notifications/ }));
    const panel = await screen.findByRole('tabpanel');
    const list = await within(panel).findByRole('list', { name: 'All notifications' }, { timeout: 4000 });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(panel).getByRole('link', { name: 'See all notifications' })).toHaveAttribute('href', '/notifications');
    expect(within(list).getAllByText(/^Unread:/).length).toBeGreaterThan(0);
    await user.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Mark all as read' })).toBeNull(), { timeout: 4000 });
    expect(within(panel).queryByText(/^Unread:/)).toBeNull();
  });

  it('switched on: the Help tab shows the help text and its button opens the Support chat', { timeout: 20000 }, async () => {
    adminStore.setModule('messenger_notifications_help', true);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const tabs = await openDock();
    await user.click(within(tabs).getByRole('tab', { name: /^Help/ }));
    const panel = await screen.findByRole('tabpanel');
    expect(await within(panel).findByRole('link', { name: 'Report a bug and more on the Help page' }, { timeout: 4000 })).toHaveAttribute('href', '/help');
    await user.click(within(panel).getByRole('button', { name: 'Chat with Support' }));
    await waitFor(() => expect(useChatDock.getState().tab).toBe('support'));
    expect(await screen.findByLabelText('Start a new chat')).toBeInTheDocument();
  });

  it('switched on, on a phone: four tabs, and Support opens with quick help above Contact the team', { timeout: 20000 }, async () => {
    // A phone-width screen (Joey, 2026-11-28, from the preview: "Apply the suggested").
    const real = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes('max-width: 639px'), media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      adminStore.setModule('messenger_notifications_help', true);
      bump();
      const user = userEvent.setup();
      renderAt('/');
      const tabs = await openDock();
      expect(within(tabs).getByRole('tab', { name: /Notifications/ })).toBeInTheDocument();
      expect(within(tabs).queryByRole('tab', { name: /^Help/ })).toBeNull();
      // A request for the Help tab lands on Support, where Help now lives.
      act(() => { useChatDock.getState().openTab('help'); });
      expect(within(tabs).getByRole('tab', { name: /Support/ })).toHaveAttribute('aria-selected', 'true');
      const panel = await screen.findByRole('tabpanel');
      expect(await within(panel).findByText('Quick help')).toBeInTheDocument();
      // One short line under the Support heading on a phone.
      expect(screen.getByText('Quick answers, or message the team.')).toBeInTheDocument();
      expect(within(panel).getByRole('link', { name: 'Report a bug and more on the Help page' })).toHaveAttribute('href', '/help');
      expect(within(panel).queryByLabelText('Start a new chat')).toBeNull();
      await user.click(within(panel).getByRole('button', { name: 'Contact the team' }));
      expect(await within(panel).findByLabelText('Start a new chat')).toBeInTheDocument();
    } finally {
      window.matchMedia = real;
    }
  });
});
