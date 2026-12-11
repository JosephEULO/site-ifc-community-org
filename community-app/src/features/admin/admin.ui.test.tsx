import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return { router, view };
}

describe('Super-admin tools UI', () => {
  it('switching Events off hides it from members and shows a notice on its page', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const { view } = renderAt('/admin?tab=modules');
    await user.click(await screen.findByRole('switch', { name: 'Events' }));
    expect(await screen.findByRole('switch', { name: 'Events', checked: false })).toBeInTheDocument();
    view.unmount();

    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    expect(await screen.findByRole('heading', { name: 'Events is switched off' })).toBeInTheDocument();
    for (const nav of screen.getAllByRole('navigation', { name: 'Main' })) {
      expect(within(nav).queryByRole('link', { name: /events/i })).not.toBeInTheDocument();
    }
  });

  it('Per Room: each Room lists its switches and how many are on (looks only, Nov 28)', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const { view } = renderAt('/admin?tab=modules');
    const section = await screen.findByRole('region', { name: 'Per Room' });
    const row = within(section).getAllByRole('listitem')[0]!;
    const room = row.querySelector('p')!.textContent!;
    expect(within(row).getAllByRole('switch')).toHaveLength(4);
    expect(within(row).getByText('4 of 4 on')).toBeInTheDocument();
    await user.click(within(row).getByRole('switch', { name: `Events in ${room}` }));
    expect(await within(row).findByRole('switch', { name: `Events in ${room}`, checked: false })).toBeInTheDocument();
    expect(within(row).getByText('3 of 4 on')).toBeInTheDocument();
    await user.click(within(row).getByRole('switch', { name: `Events in ${room}` }));
    expect(await within(row).findByText('4 of 4 on')).toBeInTheDocument();
    view.unmount();
  });

  it('renames a Room and the new name shows on its page', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const { view } = renderAt('/admin?tab=spaces');
    await user.click(await screen.findByRole('button', { name: 'Edit Crew Call' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Crew Call Testville');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Crew Call Testville' })).toBeInTheDocument();
    view.unmount();

    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/crew-call');
    expect(await screen.findByRole('heading', { name: 'Crew Call Testville', level: 1 })).toBeInTheDocument();
  });

  it('asks for confirmation before changing who can join a Room', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=spaces');
    await user.click(await screen.findByRole('button', { name: 'Edit Crew Call' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Who can join'), 'private');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/changes who can see/);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm and save' }));
    const card = (await screen.findByRole('heading', { name: 'Crew Call' })).closest('div')!.parentElement!;
    expect(within(card).getByText('Private, invite only')).toBeInTheDocument();
  });

  it('groups each category\'s roles under collapsed department headers', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=roles');
    const filmmaker = (await screen.findByRole('heading', { name: 'Filmmaker', level: 3 })).closest('section')!;
    const directing = within(filmmaker).getByRole('button', { name: /Directing/ });
    expect(directing).toHaveAttribute('aria-expanded', 'false');
    expect(directing).toHaveTextContent(/\d+ roles/);
    expect(within(filmmaker).queryByRole('button', { name: 'Retire Director' })).not.toBeInTheDocument();
    await user.click(directing);
    expect(directing).toHaveAttribute('aria-expanded', 'true');
    expect(within(filmmaker).getByRole('button', { name: 'Retire Director' })).toBeInTheDocument();
    const artist = screen.getByRole('heading', { name: 'Artist', level: 3 }).closest('section')!;
    const headers = within(artist).getAllByRole('button', { expanded: false }).map((b) => b.textContent);
    expect(headers.at(-1)).toMatch(/^Other/);
  });

  it('adds a role and logs it', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=roles');
    await user.type(await screen.findByLabelText('Role name'), 'Armorer');
    await user.click(screen.getByRole('checkbox', { name: 'Demo reel' }));
    await user.click(screen.getByRole('button', { name: 'Add role' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Added Armorer');
    expect(screen.getByText('Armorer', { selector: 'li span' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Audit Log' }));
    expect(await screen.findByText('Added the role Armorer')).toBeInTheDocument();
  });
});
