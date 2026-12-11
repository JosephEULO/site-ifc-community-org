/**
 * The Studio top bar's messages panel and its call buttons (Joey's mockup, 2026-11-15), on the demo backend.
 * Nothing is streamed: a call is a private meeting in the demo Live store plus an invite sent with sendMessage.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { getConversation, listConversations, markConversationRead, sendMessage } from '@/core/collab';
import { useLayoutStore } from '@/core/layout';
import { getMeeting, resetDemoLive, saveLiveSettings } from '@/core/live';
import { useSettingsStore } from '@/core/settings/settingsStore';

vi.mock('@/core/live/sdkLoaders', () => ({ loadAgora: null, loadZoomVideo: null, loadZoomMeeting: null, loadHls: null }));

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const maya = () => buildViewer('m-maya');
const admin = () => buildViewer('m-joseph');

async function openPanel(name: RegExp = /^Messages/) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name }, W));
  const panel = await screen.findByRole('dialog', { name: 'Messages' }, W);
  return { user, panel };
}

/** Joseph writes to Maya first, so both have a conversation (Maya takes messages from any member for this). */
async function josephWritesToMaya() {
  useSettingsStore.getState().update('m-maya', (s) => ({ ...s, privacy: { ...s.privacy, whoCanMessage: 'everyone' } }));
  const sent = await sendMessage(admin(), 'm-maya', 'Are you free for the table read?');
  if (!sent.ok) throw new Error(sent.errors.join(' '));
  return sent.value;
}

beforeEach(() => {
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  resetDemoLive();
});

describe('Studio messages panel', () => {
  it('lists real conversations with unread counts; opening one shows its messages and marks it read', { timeout: 20000 }, async () => {
    renderAt('/');
    const { user, panel } = await openPanel(/^Messages, 1 unread/);
    const list = within(panel).getByRole('list', { name: 'Your conversations' });
    const row = within(list).getByRole('button', { name: /Theo Marsh/ });
    expect(row).toHaveTextContent('Send me the sides whenever you’re ready.');
    expect(row).toHaveTextContent('1 unread');

    await user.click(row);
    const messages = await within(panel).findByRole('list', { name: 'Messages with Theo Marsh' }, W);
    expect(within(messages).getByText(/I saw your reel in Actors & Crew/)).toBeInTheDocument();
    await waitFor(async () => expect((await listConversations(maya()))[0]!.unread).toBe(0), W);
    await waitFor(() => expect(within(list).getByRole('button', { name: /Theo Marsh/ })).not.toHaveTextContent('unread'), W);
    expect(row).toHaveAttribute('aria-current', 'true');
  });

  it('sends a message from the composer', { timeout: 20000 }, async () => {
    renderAt('/');
    const { user, panel } = await openPanel();
    await user.click(within(panel).getByRole('button', { name: /Theo Marsh/ }));
    await user.type(await within(panel).findByLabelText('Message Theo Marsh', undefined, W), 'The sides are on their way.');
    await user.click(within(panel).getByRole('button', { name: 'Send' }));
    const messages = within(panel).getByRole('list', { name: 'Messages with Theo Marsh' });
    expect(await within(messages).findByText('The sides are on their way.', undefined, W)).toBeInTheDocument();
    const saved = await getConversation(maya(), 'conv-theo-maya');
    expect(saved?.messages.at(-1)?.body).toBe('The sides are on their way.');
  });

  it('the Unread tab shows only conversations with something new', { timeout: 20000 }, async () => {
    await josephWritesToMaya();
    await markConversationRead(maya(), 'conv-theo-maya');
    renderAt('/');
    const { user, panel } = await openPanel();
    const tabs = within(panel).getByRole('tablist', { name: 'Which conversations' });
    expect(within(tabs).getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel).getAllByRole('button', { name: /Theo Marsh|Joseph A\. Eulo/ })).toHaveLength(2);
    await user.click(within(tabs).getByRole('tab', { name: 'Unread (1)' }));
    expect(within(tabs).getByRole('tab', { name: 'Unread (1)' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel).getByRole('button', { name: /Joseph A\. Eulo/ })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /Theo Marsh/ })).not.toBeInTheDocument();
  });

  it('expand opens the full Messages page on the open conversation; Esc closes and focus returns to the icon', { timeout: 20000 }, async () => {
    const router = renderAt('/');
    let { user, panel } = await openPanel();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Messages' })).not.toBeInTheDocument(), W);
    expect(screen.getByRole('button', { name: /^Messages/ })).toHaveFocus();

    ({ user, panel } = await openPanel());
    await user.click(within(panel).getByRole('button', { name: /Theo Marsh/ }));
    await within(panel).findByRole('list', { name: 'Messages with Theo Marsh' }, W);
    await user.click(within(panel).getByRole('link', { name: 'Open the full Messages page' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/conv-theo-maya'), W);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Messages' })).not.toBeInTheDocument(), W);
  });

  it('shows an empty state when there are no conversations', { timeout: 20000 }, async () => {
    renderAt('/', 'lab');
    const { panel } = await openPanel();
    expect(await within(panel).findByText('No messages yet', undefined, W)).toBeInTheDocument();
  });
});

describe('Call buttons in a 1:1 chat', () => {
  it('with Meetings switched off, says calls aren’t on yet and creates nothing', { timeout: 20000 }, async () => {
    const convId = await josephWritesToMaya();
    const router = renderAt('/', 'admin');
    const { user, panel } = await openPanel();
    await user.click(within(panel).getByRole('button', { name: /Maya Okafor/ }));
    await user.click(await within(panel).findByRole('button', { name: 'Call Maya Okafor' }, W));
    expect(await within(panel).findByText('Calls aren’t switched on yet.', undefined, W)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Video call Maya Okafor' }));
    expect(within(panel).getByText('Calls aren’t switched on yet.')).toBeInTheDocument();
    expect((await getConversation(admin(), convId))?.messages).toHaveLength(1);
    expect(router.state.location.pathname).toBe('/');
  });

  it('with Meetings on, starts a private room for the two of them and posts the invite in the chat', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { meetingsOn: true });
    const convId = await josephWritesToMaya();
    const router = renderAt('/', 'admin');
    const { user, panel } = await openPanel();
    await user.click(within(panel).getByRole('button', { name: /Maya Okafor/ }));
    await user.click(await within(panel).findByRole('button', { name: 'Video call Maya Okafor' }, W));

    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/meetings\//), W);
    const meetingId = router.state.location.pathname.split('/').pop()!;
    expect(await screen.findByRole('heading', { level: 1, name: 'Video call: Joseph A. Eulo and Maya Okafor' }, W)).toBeInTheDocument();

    const room = await getMeeting(maya(), meetingId);
    expect(room?.status).toBe('live');
    expect(room?.privateFor).toEqual(['m-joseph', 'm-maya']);
    expect(await getMeeting(buildViewer('m-rosa'), meetingId)).toBeNull();

    const chat = await getConversation(maya(), convId);
    expect(chat?.messages.at(-1)?.body).toMatch(new RegExp(`^Joseph A\\. Eulo started a call\\. Join: https?://.+/meetings/${meetingId}$`));
  });

  it('no call is placed to someone you can’t write to', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { meetingsOn: true });
    const convId = await josephWritesToMaya();
    // Maya closes her messages; Joseph can still read the conversation but not write or call.
    useSettingsStore.getState().update('m-maya', (s) => ({ ...s, privacy: { ...s.privacy, whoCanMessage: 'nobody' } }));
    renderAt('/', 'admin');
    const { panel } = await openPanel();
    await userEvent.click(within(panel).getByRole('button', { name: /Maya Okafor/ }));
    expect(await within(panel).findByRole('button', { name: 'Call Maya Okafor' }, W)).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Video call Maya Okafor' })).toBeDisabled();
    expect(within(panel).getByText('Maya Okafor isn’t taking messages from you right now.')).toBeInTheDocument();
    expect((await getConversation(admin(), convId))?.messages).toHaveLength(1);
  });
});
