/** Admin, Members, Onboarding (file 67): the public site's sign-up cards, an Invite button and a copyable invite link. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('Onboarding sign-ups in Admin, Members', () => {
  it('starts off and says where to turn it on', { timeout: 20000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members');
    const section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    expect(within(section).getByText(/sign-ups are off/)).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'Turn it on in Modules' })).toHaveAttribute('href', '/admin?tab=modules');
  });

  it('lists every answer, invites, and gives a copyable link', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const view = renderAt('/admin?tab=members');
    const section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    expect(await within(section).findByRole('heading', { name: 'Nia Reyes' }, W)).toBeInTheDocument();
    expect(within(section).getByText('nia.reyes@example.test')).toBeInTheDocument();
    expect(within(section).getByText('Something else: Foley artist and location sound recordist')).toBeInTheDocument();
    expect(within(section).getByText('Newark, New Jersey, United States')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'https://vimeo.com/example-reel' })).toHaveAttribute('target', '_blank');
    expect(within(section).getAllByText('Find paid work').length).toBeGreaterThan(0);
    // Joined people are tucked away.
    expect(within(section).getByText('Joined (1)')).toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: 'Invite Nia Reyes' }));
    expect(await within(section).findByRole('button', { name: 'Invite Nia Reyes again' }, W)).toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: 'Copy the invite link for Nia Reyes' }));
    const link = await within(section).findByRole('textbox', { name: 'Invite link for Nia Reyes' }, W);
    expect((link as HTMLInputElement).value).toMatch(/\/join\?invite=[0-9a-f]{64}$/);
    view.unmount();

    // The link fills in the join form for a visitor.
    useSession.setState({ accountId: 'visitor' });
    renderAt(`/join?invite=${(link as HTMLInputElement).value.split('invite=')[1]}`);
    expect(await screen.findByText(/^Welcome, Nia. We filled this in/, {}, W)).toBeInTheDocument();
    expect(screen.getByLabelText('First name')).toHaveValue('Nia');
    expect(screen.getByLabelText('Last name')).toHaveValue('Reyes');
    expect(screen.getByLabelText('Email')).toHaveValue('nia.reyes@example.test');
    // The link's token is kept so the card can fill their profile once they've joined and confirmed (Governor M1).
    expect(localStorage.getItem('ifc-onboarding-invite')).toBe((link as HTMLInputElement).value.split('invite=')[1]);
  });

  it('front door v2: shows the card’s photo (community avatar shape), pronouns and bio only while the switch is on', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const off = renderAt('/admin?tab=members');
    let section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    await within(section).findByRole('heading', { name: 'Nia Reyes' }, W);
    expect(within(section).queryByText('she/her')).not.toBeInTheDocument();
    expect(within(section).queryByText(/I light small stories/)).not.toBeInTheDocument();
    off.unmount();

    adminStore.replaceModules({ onboarding: true, front_door_v2: true });
    renderAt('/admin?tab=members');
    section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    const heading = await within(section).findByRole('heading', { name: 'Nia Reyes' }, W);
    expect(within(section).getByText('she/her')).toBeInTheDocument();
    expect(within(section).getByText('“I light small stories with big feelings.”').tagName).toBe('BLOCKQUOTE');
    // The photo sits in the community's avatar: a rounded square (rounded-[22%]), never a circle. The preview has no
    // photo, so the initials show.
    const card = heading.closest('div.flex.min-w-0.items-center') as HTMLElement;
    const avatar = card.querySelector('[aria-hidden]') as HTMLElement;
    expect(avatar.className).toContain('rounded-[22%]');
    expect(avatar.className).not.toContain('rounded-full');
    expect(avatar.textContent).toBe('NR');
  });

  it('removes a sign-up only after asking', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    await within(section).findByRole('heading', { name: 'Nia Reyes' }, W);
    await user.click(within(section).getByRole('button', { name: 'Remove Nia Reyes’s sign-up' }));
    const ask = within(section).getByRole('group', { name: 'Remove Nia Reyes’s sign-up' });
    expect(within(ask).getByText(/for good\?/)).toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }));
    expect(within(section).getByRole('heading', { name: 'Nia Reyes' })).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Remove Nia Reyes’s sign-up' }));
    await user.click(within(section).getByRole('button', { name: 'Yes, remove' }));
    await waitFor(() => expect(within(section).queryByRole('heading', { name: 'Nia Reyes' })).not.toBeInTheDocument(), W);
    expect(within(section).getByRole('heading', { name: 'Tomás Oliveira dos Santos Pereira' })).toBeInTheDocument();
  });

  it('is only for the Super Admin', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'moderator' });
    renderAt('/admin?tab=members');
    await waitFor(() => expect(document.body.textContent).not.toBe(''), W);
    expect(screen.queryByRole('region', { name: /^Onboarding/ })).not.toBeInTheDocument();
  });
});
