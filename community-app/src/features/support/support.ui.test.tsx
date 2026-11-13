import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('the Support messenger window', () => {
  it('a member opens it from the corner, asks a question and gets an answer labelled AI', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/');
    await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
    await user.click(await screen.findByRole('tab', { name: 'Support' }));
    const dock = await screen.findByRole('dialog', { name: 'Support' });
    await user.type(within(dock).getByLabelText('Start a new chat'), 'How do I apply to the Lab?');
    await user.click(within(dock).getByRole('button', { name: 'Send' }));
    const messages = await within(dock).findByRole('list', { name: 'Messages' });
    expect(within(messages).getByText('How do I apply to the Lab?')).toBeInTheDocument();
    expect(await within(messages).findByText('AI')).toBeInTheDocument();
    // It stays open while the member moves to another page.
    await user.click(screen.getAllByRole('link', { name: /Spaces/ })[0]!);
    expect(await screen.findByRole('dialog', { name: 'Support' })).toBeInTheDocument();
  });

  it('asking for a person hands the chat to the team, and Escape minimises the window', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/');
    await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
    await user.click(await screen.findByRole('tab', { name: 'Support' }));
    const dock = await screen.findByRole('dialog', { name: 'Support' });
    await user.type(within(dock).getByLabelText('Start a new chat'), 'My membership looks wrong{Enter}');
    await user.click(await within(dock).findByRole('button', { name: 'Ask for a person' }));
    expect(await within(dock).findByText('Waiting for a person')).toBeInTheDocument();
    await user.click(within(dock).getByLabelText('Your message'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Support' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^Open chats/ })).toHaveFocus();
  });

  it('visitors who are not signed in get no chat button', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/');
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('button', { name: /^Open chats/ })).not.toBeInTheDocument();
  });

  it('the Help page opens the same window, and a bug report reaches the team', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/help');
    await user.click(await screen.findByRole('button', { name: 'Open the chat' }));
    const dock = await screen.findByRole('dialog', { name: 'Support' });
    await waitFor(() => expect(within(dock).getByLabelText('Start a new chat')).toHaveFocus());
    const form = screen.getByRole('form', { name: 'Report a bug' });
    await user.type(within(form).getByLabelText('What happened?'), 'The Events page is blank');
    await user.click(within(form).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('Thank you. Your report is with the team.')).toBeInTheDocument();
  });
});

describe('the support team', () => {
  it('a moderator sees the chat in the Support inbox and replies as the team', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/');
    await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
    await user.click(await screen.findByRole('tab', { name: 'Support' }));
    const dock = await screen.findByRole('dialog', { name: 'Support' });
    await user.type(within(dock).getByLabelText('Start a new chat'), 'Can someone check my tier?{Enter}');
    await within(dock).findByRole('list', { name: 'Messages' });

    cleanup();
    useSession.setState({ accountId: 'moderator' });
    renderAt('/support');
    await user.click(await screen.findByRole('button', { name: /Maya Okafor/ }));
    await user.type(await screen.findByLabelText('Reply as the support team'), 'Checking now.');
    await user.click(screen.getByRole('button', { name: 'Reply' }));
    expect(await screen.findAllByText('Checking now.')).not.toHaveLength(0);
  });

  it('Space-only moderators and members cannot open the inbox', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/support');
    expect(await screen.findByText('Support team only')).toBeInTheDocument();
  });
});
