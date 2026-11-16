import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Messages', () => {
  it('a member opens a conversation and replies', async () => {
    const user = userEvent.setup();
    renderAt('/messages');
    await user.click(await screen.findByRole('button', { name: /Theo Marsh/ }));
    const thread = await screen.findByRole('list', { name: 'Messages with Theo Marsh' });
    expect(within(thread).getByText(/Send me the sides/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Message Theo Marsh'), 'Sending them tonight.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sending them tonight.')).toBeInTheDocument();
  });

  it('“Message” on a profile opens the conversation you already have', async () => {
    const user = userEvent.setup();
    const router = renderAt('/members/theo-marsh');
    await user.click(await screen.findByRole('button', { name: 'Message Theo Marsh' }, { timeout: 4000 }));
    expect(router.state.location.pathname).toBe('/messages/conv-theo-maya');
  });

  it('“New message” in Messages finds a member and starts a conversation (Joey, 2026-11-14)', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/messages');
    await user.click(await screen.findByRole('button', { name: 'New message' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    await user.type(within(dialog).getByLabelText('To'), 'rosa');
    await user.click(await within(dialog).findByRole('button', { name: /Rosa Delgado/ }, { timeout: 4000 }));
    await user.type(await within(dialog).findByLabelText('Your message', undefined, { timeout: 4000 }), 'Hi Rosa, loved your short.');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/conv-/), { timeout: 4000 });
    expect(await screen.findByText('Hi Rosa, loved your short.')).toBeInTheDocument();
  });

  it('“New message” to someone you already talk to opens that conversation', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/messages');
    await user.click(await screen.findByRole('button', { name: 'New message' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    await user.type(within(dialog).getByLabelText('To'), 'theo');
    await user.click(await within(dialog).findByRole('button', { name: /Theo Marsh/ }, { timeout: 4000 }));
    await user.click(await within(dialog).findByRole('button', { name: 'Open conversation' }, { timeout: 4000 }));
    expect(router.state.location.pathname).toBe('/messages/conv-theo-maya');
  });
});

describe('the chat dock', () => {
  it('opens on the Lounge; a member posts, then switches to Messages', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
    const dock = await screen.findByRole('dialog', { name: 'Lounge' });
    expect(await within(dock).findByText(/Anyone shooting this weekend/)).toBeInTheDocument();
    await user.type(within(dock).getByLabelText('Message the Lounge'), 'Hello from Newark!');
    await user.click(within(dock).getByRole('button', { name: 'Send' }));
    expect(await within(dock).findByText('Hello from Newark!')).toBeInTheDocument();
    await user.click(within(dock).getByRole('tab', { name: /Messages/ }));
    expect(await screen.findByRole('dialog', { name: 'Messages' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Your conversations' })).toBeInTheDocument();
  });
});

describe('Projects and Challenges', () => {
  it('Challenges have their own page, apart from Projects', async () => {
    renderAt('/challenges');
    expect(await screen.findByRole('heading', { name: 'Challenges', level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'One Location, One Light' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Graveyard Shift' })).not.toBeInTheDocument();
  });
});

describe('casting calls', () => {
  it('a member from the Talent tier up applies with a reel link, and sees where it stands', async () => {
    const user = userEvent.setup();
    renderAt('/casting/cc-marisol', 'lab'); // Rosa, Filmmaker tier (Maya posted it)
    expect(await screen.findByRole('heading', { level: 1, name: /lead role/ })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Apply' }));
    const dialog = await screen.findByRole('dialog');
    // The sample call has two roles (Casting Calls module), so the applicant picks one.
    await user.click(within(dialog).getByRole('radio', { name: /Marisol/ }));
    await user.type(within(dialog).getByLabelText('Why you’re right for it'), 'I grew up in a toll booth family.');
    await user.type(within(dialog).getByLabelText(/Your reel/), 'https://vimeo.com/123456789');
    await user.click(within(dialog).getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText(/You applied for Marisol, 30s on/)).toBeInTheDocument();
  });
});

describe('the Screening room', () => {
  it('a moderator reviews a waiting film and lists it', async () => {
    const user = userEvent.setup();
    renderAt('/screening', 'moderator');
    const review = await screen.findByRole('region', { name: /Waiting for your review/ });
    await user.click(within(review).getByRole('link', { name: /Signal/ }));
    await user.click(await screen.findByRole('button', { name: 'List it' }));
    expect(await screen.findByRole('heading', { name: 'Signal', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'List it' })).not.toBeInTheDocument();
  });
});

describe('Discover', () => {
  it('open calls and top posts each show a picture', async () => {
    renderAt('/discover');
    const calls = await screen.findByRole('region', { name: /Open calls/ });
    expect((await within(calls).findAllByRole('img')).length).toBeGreaterThanOrEqual(3);
    const posts = await screen.findByRole('region', { name: /Top posts/ });
    expect((await within(posts).findAllByRole('img')).length).toBeGreaterThan(0);
    const spaces = await screen.findByRole('region', { name: /New Spaces/ });
    expect((await within(spaces).findAllByRole('img')).length).toBeGreaterThan(0);
  });
});
