import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { resetDemoCollab, setBlocked } from '@/core/collab/mockCollab';
import { MOCK_KEY, resetMessengerDemo, startCall } from '@/core/messenger';
import { useChatDock } from '@/features/support/ChatDock';
import { useDockedChats } from '@/features/support/DockedChats';
import { activeAgo } from './ChatHeadParts';
import { useCallStore } from './callStore';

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
/** A call from Theo ringing for Maya (the preview's signed-in member), as the e2e tests and screenshots place it. */
const ringFromTheo = (kind: 'voice' | 'video' = 'video') => window.localStorage.setItem(MOCK_KEY, JSON.stringify({
  calls: [{ id: 'call-ring-1', callerId: 'm-theo', calleeId: 'm-maya', kind, status: 'ringing', createdAt: new Date().toISOString() }], lastActive: {},
}));
const stored = () => JSON.parse(window.localStorage.getItem(MOCK_KEY) ?? '{"calls":[]}') as { calls: { id: string; status: string }[] };

describe('Messenger chat heads and calls (messenger_chat_heads, MSG-001)', () => {
  beforeEach(() => { screenIs(true); resetMessengerDemo(); adminStore.setModule('docked_desktop_chat', true); });
  afterEach(() => {
    window.matchMedia = real;
    adminStore.setModule('docked_desktop_chat', false);
    adminStore.setModule('messenger_chat_heads', false);
    resetMessengerDemo();
    resetDemoCollab();
    act(() => { useDockedChats.getState().reset(); useCallStore.getState().clear(); useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); });
  });

  it('"Active 3h ago" comes from the real last-active time', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(activeAgo('2026-12-22T09:00:00Z', now)).toEqual({ key: 'activeHours', count: 3 });
    expect(activeAgo('2026-12-22T11:55:00Z', now)).toEqual({ key: 'activeMinutes', count: 5 });
    expect(activeAgo('2026-12-20T11:00:00Z', now)).toEqual({ key: 'activeDays', count: 2 });
    expect(activeAgo(null, now)).toBeNull();
  });

  it('switch off: the docked chat is exactly as before (no call buttons, no ringing, recent chats as square bubbles)', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('messenger_chat_heads')).toBe(false);
    ringFromTheo();
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const rail = await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    await user.click(await within(rail).findByRole('button', { name: /^Open chat with Theo/ }, { timeout: 4000 }));
    const win = await screen.findByRole('region', { name: /^Chat with Theo/ }, { timeout: 4000 });
    expect(within(win).queryByRole('button', { name: /^Call Theo/ })).toBeNull();
    expect(within(win).queryByRole('button', { name: /^Video call Theo/ })).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // Minimising unmounts the window as before.
    await user.click(within(win).getByRole('button', { name: /^Minimise chat with Theo/ }));
    await waitFor(() => expect(document.querySelector('section[aria-label^="Chat with Theo"]')).toBeNull());
  });

  it('on: the window has photo, name, last active and four icons; minimise folds it into a bubble that reopens it as left; close removes both', { timeout: 25000 }, async () => {
    adminStore.setModule('messenger_chat_heads', true);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const rail = await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    await user.click(await within(rail).findByRole('button', { name: /^Open chat with Theo/ }, { timeout: 4000 }));
    const win = await screen.findByRole('region', { name: /^Chat with Theo/ }, { timeout: 4000 });
    for (const name of [/^Call Theo/, /^Video call Theo/, /^Minimise chat with Theo/, /^Close chat with Theo/]) expect(within(win).getByRole('button', { name })).toBeInTheDocument();
    // Theo shows as online in the preview, so "Active now"; someone offline reads "Active 3h ago" (activeAgo above).
    expect(await within(win).findByText(/^Active (now|\d+h ago)$/, undefined, { timeout: 4000 })).toBeInTheDocument();
    await user.type(within(win).getByLabelText(/^Message Theo/), 'Half a thought');
    await user.click(within(win).getByRole('button', { name: /^Minimise chat with Theo/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^Chat with Theo/ })).toBeNull());
    // The bubble is the chat head: still there, and it brings the chat back with the words left in the box.
    await user.click(within(rail).getByRole('button', { name: /^Open chat with Theo/ }));
    const again = await screen.findByRole('region', { name: /^Chat with Theo/ });
    expect(within(again).getByLabelText(/^Message Theo/)).toHaveValue('Half a thought');
    await user.click(within(again).getByRole('button', { name: /^Close chat with Theo/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^Chat with Theo/ })).toBeNull());
    expect(within(rail).queryByRole('button', { name: /^Open chat with Theo/ })).toBeNull();
    expect(useDockedChats.getState().open).toEqual([]);
  });

  it('on: several minimised chats are several bubbles', async () => {
    adminStore.setModule('messenger_chat_heads', true);
    bump();
    renderAt('/');
    await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    act(() => { useDockedChats.getState().openChat('conv-theo-maya'); useDockedChats.getState().minimise('conv-theo-maya'); });
    const rail = screen.getByRole('navigation', { name: 'Recent chats' });
    expect(await within(rail).findByRole('button', { name: /^Open chat with Theo/ })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /^Close chat with Theo/ })).toBeInTheDocument();
  });

  it('on: an outgoing call shows their name and "Calling…" with camera, mic and hang up', { timeout: 20000 }, async () => {
    adminStore.setModule('messenger_chat_heads', true);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const rail = await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    await user.click(await within(rail).findByRole('button', { name: /^Open chat with Theo/ }, { timeout: 4000 }));
    const win = await screen.findByRole('region', { name: /^Chat with Theo/ }, { timeout: 4000 });
    await user.click(within(win).getByRole('button', { name: /^Call Theo/ }));
    const call = await screen.findByRole('dialog', { name: /^Call with Theo/ }, { timeout: 4000 });
    expect(within(call).getByText('Calling…')).toBeInTheDocument();
    for (const name of ['Turn camera on', 'Mute', 'Hang up']) expect(within(call).getByRole('button', { name })).toBeInTheDocument();
    expect(stored().calls[0]?.status).toBe('ringing');
    await user.click(within(call).getByRole('button', { name: 'Hang up' }));
    expect(await within(call).findByText('Call cancelled.')).toBeInTheDocument();
    expect(stored().calls[0]?.status).toBe('cancelled');
  });

  it('on: an incoming call rings with Accept and Decline; Decline stops it, Accept connects', { timeout: 25000 }, async () => {
    adminStore.setModule('messenger_chat_heads', true);
    ringFromTheo('video');
    bump();
    const user = userEvent.setup();
    renderAt('/');
    const ring = await screen.findByRole('alertdialog', { name: /^Theo Marsh is calling/ }, { timeout: 6000 });
    expect(within(ring).getByText('Incoming video call')).toBeInTheDocument();
    await user.click(within(ring).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(stored().calls[0]?.status).toBe('declined');

    ringFromTheo('voice');
    const again = await screen.findByRole('alertdialog', { name: /^Theo Marsh is calling/ }, { timeout: 8000 });
    await user.click(within(again).getByRole('button', { name: 'Accept' }));
    const call = await screen.findByRole('dialog', { name: /^Call with Theo/ }, { timeout: 4000 });
    expect(stored().calls[0]?.status).toBe('accepted');
    expect(within(call).getByText(/^0:0\d$/)).toBeInTheDocument();
  });

  it('the tabbed window and the Messages page show the call buttons only while on (MSG-002)', { timeout: 25000 }, async () => {
    bump();
    renderAt('/messages/conv-theo-maya');
    await screen.findByRole('list', { name: /Theo/ }, { timeout: 6000 });
    expect(screen.queryByRole('button', { name: /^Call Theo/ })).toBeNull();
    cleanup();

    adminStore.setModule('messenger_chat_heads', true);
    bump();
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByRole('navigation', { name: 'Recent chats' }, { timeout: 4000 });
    act(() => { useChatDock.setState({ open: true, tab: 'messages', conversationId: 'conv-theo-maya' }); });
    expect(await screen.findByRole('button', { name: /^Video call Theo/ }, { timeout: 6000 })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^Call Theo/ }));
    expect(await screen.findByRole('dialog', { name: /^Call with Theo/ }, { timeout: 4000 })).toBeInTheDocument();
    expect(stored().calls[0]?.status).toBe('ringing');
  });

  it('a blocked member can\'t call, and the refusal doesn\'t say why', async () => {
    adminStore.setModule('messenger_chat_heads', true);
    const maya = buildViewer('m-maya');
    expect((await setBlocked(maya, 'm-theo', true)).ok).toBe(true);
    const r = await startCall(buildViewer('m-theo'), 'm-maya', 'voice');
    expect(r).toEqual({ ok: false, errors: ['You can’t call this member.'] });
    const r2 = await startCall(maya, 'm-theo', 'video');
    expect(r2.ok).toBe(false);
    expect(stored().calls).toEqual([]);
  });
});
