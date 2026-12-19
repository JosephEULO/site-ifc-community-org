import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { resetDemoCollab } from '@/core/collab';
import { useLayoutStore } from '@/core/layout';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const list = () => screen.findByRole('region', { name: /Open Casting Calls|Lead|Supporting|Background|Voice|Saved|My Calls/ }, W);

describe('Studio Casting Calls (Builder 2, 2026-11-16)', () => {
  beforeEach(() => {
    resetDemoCollab();
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
  });

  it('shows the header, role tabs, cards with the mockup’s line, and the right column', async () => {
    renderAt('/casting');
    expect(await screen.findByRole('heading', { level: 1, name: 'Casting Calls' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const tabs = screen.getByRole('group', { name: 'Kinds of role' });
    expect(within(tabs).getByRole('button', { name: 'All Roles' })).toHaveAttribute('aria-pressed', 'true');
    // Maya is a Talent member: she can apply but not post, so there is no "My Calls" tab.
    expect(within(tabs).queryByRole('button', { name: 'My Calls' })).not.toBeInTheDocument();
    const region = await list();
    expect(await within(region).findByRole('link', { name: 'Diner regulars for a music video' }, W)).toBeInTheDocument();
    expect(within(region).getAllByText(/Non-union • 2 roles • NJ/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Posting casting calls starts at Collective\+ Creator/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Casting Spotlight' })).toBeInTheDocument();
  });

  it('filters by kind of role and union status', async () => {
    renderAt('/casting');
    await list();
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of role' })).getByRole('button', { name: 'Voice' }));
    const region = await list();
    expect(within(region).getByRole('link', { name: 'Narrator for a documentary short' })).toBeInTheDocument();
    expect(within(region).queryByRole('link', { name: 'Diner regulars for a music video' })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of role' })).getByRole('button', { name: 'All Roles' }));
    await userEvent.selectOptions(screen.getByLabelText('Union status'), 'sag_aftra');
    expect(await within(await list()).findByRole('link', { name: 'Two sisters for a pilot presentation' }, W)).toBeInTheDocument();
    expect(within(await list()).queryByRole('link', { name: 'Diner regulars for a music video' })).not.toBeInTheDocument();
  });

  it('saves a call privately and shows it under Saved', async () => {
    renderAt('/casting');
    const region = await list();
    await userEvent.click(await within(region).findByRole('button', { name: 'Save Diner regulars for a music video' }, W));
    const tabs = screen.getByRole('group', { name: 'Kinds of role' });
    await userEvent.click(await within(tabs).findByRole('button', { name: /Saved/ }, W));
    expect(await within(await list()).findByRole('link', { name: 'Diner regulars for a music video' }, W)).toBeInTheDocument();
  });

  it('opens a call with its roles, and applying asks which role', async () => {
    renderAt('/casting/cc-diner');
    expect(await screen.findByRole('heading', { level: 1, name: 'Diner regulars for a music video' }, W)).toBeInTheDocument();
    const roles = screen.getByRole('region', { name: 'Roles (2)' });
    expect(within(roles).getByRole('heading', { name: 'Short-order cook' })).toBeInTheDocument();
    await userEvent.click(within(roles).getByRole('button', { name: 'Apply for Short-order cook' }));
    const dialog = await screen.findByRole('dialog', {}, W);
    expect(within(dialog).getByRole('radio', { name: /Short-order cook/ })).toBeChecked();
    await userEvent.type(within(dialog).getByLabelText(/Why you’re right/), 'I flip eggs every Sunday for the family.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText(/You applied for Short-order cook/, {}, W)).toBeInTheDocument();
  });

  it('lets a Filmmaker post a call with two roles', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa, Filmmaker tier
    renderAt('/casting');
    await userEvent.click(await screen.findByRole('button', { name: 'Post a Casting Call' }, W));
    const dialog = await screen.findByRole('dialog', {}, W);
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Two cousins for a road movie');
    await userEvent.type(within(dialog).getByLabelText('About the project and the shoot'), 'Three days on the Turnpike in a borrowed van.');
    await userEvent.type(within(dialog).getByLabelText('Character or part'), 'Danny');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add another role' }));
    const parts = within(dialog).getAllByLabelText('Character or part');
    await userEvent.type(parts[1]!, 'Luz');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post casting call' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of role' })).getByRole('button', { name: 'My Calls' }));
    expect(await within(await list()).findByRole('link', { name: 'Two cousins for a road movie' }, W)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'My Casting Calls' })).toBeInTheDocument();
   }, 20_000);
});
