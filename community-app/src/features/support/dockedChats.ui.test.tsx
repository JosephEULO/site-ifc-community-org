import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useChatDock } from '@/features/support/ChatDock';
import { useDockedChats } from '@/features/support/DockedChats';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const bump = () => act(() => { useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 })); });
const real = window.matchMedia;
const screenIs = (wide: boolean) => {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes('min-width: 1024px') ? wide : false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
};

describe('Docked desktop chat (docked_desktop_chat, Joey 2026-11-28: "Build it")', () => {
  beforeEach(() => screenIs(true));
  afterEach(() => {
    window.matchMedia = real;
    adminStore.setModule('docked_desktop_chat', false);
    adminStore.setModule('message_member_search', false);
    act(() => { useDockedChats.getState().reset(); useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); });
  });

  it('starts off: the round chat button stays and there is no bubble column', async () => {
    expect(adminStore.isModuleOn('docked_desktop_chat')).toBe(false);
    renderAt('/');
    expect(await screen.findByRole('button', { name: /Open chats/ }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Recent chats' })).toBeNull();
  });

  it('switched on, on a phone: no bubble column, the tabbed chat window stays', async () => {
    screenIs(false);
    adminStore.setModule('docked_desktop_chat', true);
    bump();
    renderAt('/');
    expect(await screen.findByRole('button', { name: /Open chats/ }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Recent chats' })).toBeNull();
  });

  it('switched on, on a computer: a bubble opens a docked chat that sends, minimises back to its bubble and closes', { timeout: 20000 }, async () => {
    adminStore.setModule('docked_desktop_chat', true);
    adminStore.setModule('message_member_search', true);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const rail = await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    expect(screen.queryByRole('button', { name: /^Open chats/ })).toBeNull();
    expect(within(rail).getByRole('button', { name: 'New message' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'All chats' })).toBeInTheDocument();
    await user.click(await within(rail).findByRole('button', { name: /^Open chat with Theo/ }, { timeout: 4000 }));
    const win = await screen.findByRole('region', { name: /^Chat with Theo/ }, { timeout: 4000 });
    expect(within(rail).queryByRole('button', { name: /^Open chat with Theo/ })).toBeNull();
    await user.type(within(win).getByLabelText(/^Message Theo/), 'See you at the shoot.{Enter}');
    expect(await within(win).findByText('See you at the shoot.', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(within(win).getByRole('button', { name: 'Send a heart' })).toBeInTheDocument();
    await user.click(within(win).getByRole('button', { name: /^Minimise chat with Theo/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^Chat with Theo/ })).toBeNull());
    await user.click(within(rail).getByRole('button', { name: /^Open chat with Theo/ }));
    const again = await screen.findByRole('region', { name: /^Chat with Theo/ });
    await user.click(within(again).getByRole('button', { name: /^Close chat with Theo/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^Chat with Theo/ })).toBeNull());
    expect(useDockedChats.getState().open).toEqual([]);
  });
});
