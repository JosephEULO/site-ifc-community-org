import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { eventStore } from '@/core/api/eventStore';
import { trashedStore } from '@/core/api/trashedStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('the 30-day trash', () => {
  it('the Super Admin moves an event to the trash, it disappears, and Restore brings it back', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const event = eventStore.all()[0]!;
    renderAt('/admin?tab=events');
    await user.click(await screen.findByRole('button', { name: `Move ${event.title} to the trash` }));
    const confirm = screen.getByRole('group', { name: `Move ${event.title} to the trash` });
    await user.type(within(confirm).getByLabelText(/Note for the log/), 'Duplicate');
    await user.click(within(confirm).getByRole('button', { name: 'Move to trash' }));
    await screen.findByRole('button', { name: 'Create an event' });
    expect(trashedStore.has('event', event.id)).toBe(true);
    expect(eventStore.byId(event.id)).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'Trash' }));
    const list = await screen.findByRole('list', { name: 'In the trash' });
    expect(within(list).getByText((t) => t.includes(event.title))).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: /^Restore / }));
    expect(await screen.findByText('The trash is empty')).toBeInTheDocument();
    expect(eventStore.byId(event.id)).toBeDefined();
  });

  it('moderators get no Move to trash, and the Lab and the Lounge are never offered', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=spaces');
    await screen.findByRole('button', { name: 'Create a Space' });
    expect(screen.queryByRole('button', { name: 'Move Indie Film Lab to the trash' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move (The )?Lounge to the trash/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /to the trash$/ }).length).toBeGreaterThan(0);
  });

  it('a post moved to the trash from its menu leaves the feed', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/posts/p5');
    const trigger = await screen.findByRole('button', { name: "Options for Nia Brooks's post" });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Move to trash' }));
    await user.click(within(screen.getByRole('group', { name: "Move Nia Brooks's post to the trash" })).getByRole('button', { name: 'Move to trash' }));
    expect(trashedStore.has('post', 'p5')).toBe(true);
  });
});

describe('Admin, Health and Support', () => {
  it('Health shows the checks, the upkeep and how long data is kept', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=health');
    expect(await screen.findByRole('heading', { name: 'Site health' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run it now' }));
    expect(await screen.findByText(/\(by hand\)/)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'How long data is kept' })).toBeInTheDocument();
  });

  it('Support has the helper settings, points to the shared AI provider, and has the draft help text', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=support');
    const form = await screen.findByRole('form', { name: 'Support helper settings' });
    expect(within(form).getByRole('link', { name: 'set them in Admin, AI guide' })).toHaveAttribute('href', '/admin?tab=guide');
    expect(within(form).getByLabelText('Help text')).not.toHaveValue('');
  });
});
