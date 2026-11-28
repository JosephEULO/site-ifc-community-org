import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { findMessageRecipients, recipientQuery } from '@/core/collab';
import { buildViewer } from '@/core/api/mockApi';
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
const openMessagesTab = () => act(() => { useChatDock.getState().openTab('messages'); });

describe('New message: find members (message_member_search, Joey 2026-11-27)', () => {
  afterEach(() => {
    adminStore.setModule('message_member_search', false);
    useSettingsStore.getState().reset();
    act(() => { useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); });
  });

  it('starts off: the chat window’s Messages tab has no New message button', async () => {
    expect(adminStore.isModuleOn('message_member_search')).toBe(false);
    renderAt('/');
    await screen.findByRole('button', { name: /Open chats/ }, { timeout: 4000 });
    openMessagesTab();
    const panel = await screen.findByRole('tabpanel');
    await within(panel).findByRole('list', { name: 'Your conversations' }, { timeout: 4000 });
    expect(within(panel).queryByRole('button', { name: 'New message' })).toBeNull();
  });

  it('switched on: New message in the chat window finds a member by @handle and opens the conversation there', { timeout: 20000 }, async () => {
    adminStore.setModule('message_member_search', true);
    bump();
    const user = userEvent.setup();
    const router = renderAt('/');
    await screen.findByRole('button', { name: /Open chats/ }, { timeout: 4000 });
    openMessagesTab();
    const panel = await screen.findByRole('tabpanel');
    await user.click(await within(panel).findByRole('button', { name: 'New message' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    expect(within(dialog).getByText('Type a member’s name or @handle.')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('combobox', { name: 'To' }), '@rosa-del');
    const option = await within(dialog).findByRole('option', { name: /Rosa Delgado/ }, { timeout: 4000 });
    expect(option).toHaveTextContent('@rosa-delgado');
    await user.keyboard('{Enter}');
    await user.type(await within(dialog).findByLabelText('Your message', undefined, { timeout: 4000 }), 'Hi Rosa, from the chat window.');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(useChatDock.getState().conversationId).toMatch(/^conv-/), { timeout: 4000 });
    expect(router.state.location.pathname).toBe('/');
    expect(await screen.findByText('Hi Rosa, from the chat window.')).toBeInTheDocument();
  });

  it('switched on: everyone shows; someone who doesn’t take messages from you is marked and can’t be picked (Joey, 2026-11-28)', { timeout: 20000 }, async () => {
    adminStore.setModule('message_member_search', true);
    useSettingsStore.getState().update('m-rosa', (s) => ({ ...s, privacy: { ...s.privacy, whoCanMessage: 'nobody' } }));
    bump();
    const user = userEvent.setup();
    renderAt('/messages');
    await user.click(await screen.findByRole('button', { name: 'New message' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    await user.type(within(dialog).getByRole('combobox', { name: 'To' }), 'Rosa');
    const option = await within(dialog).findByRole('option', { name: /Rosa Delgado/ }, { timeout: 4000 });
    expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(option).toHaveTextContent('Doesn’t take messages from you');
    expect(within(option).getByRole('button')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(within(dialog).queryByLabelText('Your message')).toBeNull();
  });

  it('staff_message_anyone (off to start): a Super Admin or Moderator can write to them once it is on', async () => {
    adminStore.setModule('message_member_search', true);
    useSettingsStore.getState().update('m-rosa', (s) => ({ ...s, privacy: { ...s.privacy, whoCanMessage: 'nobody' } }));
    expect(adminStore.isModuleOn('staff_message_anyone')).toBe(false);
    const staff = buildViewer('m-joseph');
    const rosaFor = async (v: ReturnType<typeof buildViewer>) => (await findMessageRecipients(v, 'rosa-delgado')).find((m) => m.handle === 'rosa-delgado');
    expect((await rosaFor(staff))?.canMessage).toBe(false);
    adminStore.setModule('staff_message_anyone', true);
    try {
      expect((await rosaFor(staff))?.canMessage).toBe(true);
      expect((await rosaFor(buildViewer('m-maya')))?.canMessage).toBe(false);
    } finally {
      adminStore.setModule('staff_message_anyone', false);
    }
  });

  it('the search ignores a leading @ and case, and never lists you', async () => {
    adminStore.setModule('message_member_search', true);
    useSession.setState({ accountId: 'member' });
    const viewer = buildViewer('m-maya');
    expect(recipientQuery('  @@Rosa ')).toBe('rosa');
    const byHandle = await findMessageRecipients(viewer, '@ROSA-DELGADO');
    expect(byHandle.map((m) => m.handle)).toEqual(['rosa-delgado']);
    const me = viewer.member!;
    expect((await findMessageRecipients(viewer, me.handle)).some((m) => m.id === me.id)).toBe(false);
    expect(await findMessageRecipients(viewer, '   ')).toEqual([]);
  });
});
