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

  it('front door v2: shows the agreement, the policies read, the place as picked and every role; never an agreement that isn’t stored', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const off = renderAt('/admin?tab=members');
    let section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    let heading = await within(section).findByRole('heading', { name: 'Alex Rivera' }, W);
    let card = heading.closest('.flex.h-full') as HTMLElement;
    // Off: the card is as before (the copy keeps the country's code), with nothing from the website.
    expect(within(card).getByText('Newark, New Jersey, US')).toBeInTheDocument();
    expect(within(section).queryByText('Agreement')).not.toBeInTheDocument();
    expect(within(section).queryByText('Policies read')).not.toBeInTheDocument();
    off.unmount();

    adminStore.replaceModules({ onboarding: true, front_door_v2: true });
    renderAt('/admin?tab=members');
    section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    heading = await within(section).findByRole('heading', { name: 'Alex Rivera' }, W);
    card = heading.closest('.flex.h-full') as HTMLElement;
    expect(within(card).getByText('they/them')).toBeInTheDocument();
    expect(within(card).getByText('Newark, New Jersey, United States')).toBeInTheDocument();
    expect(within(card).getByText('Roles')).toBeInTheDocument();
    expect(within(card).getByText('Director · Editor')).toBeInTheDocument();
    expect(within(card).getByText(/^Agreed to Terms, Privacy and The Collective Kindness Code · .*2026/)).toBeInTheDocument();
    expect(within(card).getByText(/I’m 18 or older/)).toBeInTheDocument();
    const policies = within(card).getByText('Policies read').nextElementSibling as HTMLElement;
    const items = within(policies).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'Terms of Service v1: Opened',
      'Privacy Policy v1: Opened',
      'The Collective Kindness Code v1: Opened · Read to the end · Confirmed “I’ve read it”',
    ]);

    // The older agreement says what it covered; a card with none says so.
    const amelie = (await within(section).findByRole('heading', { name: 'Amélie Durand' }, W)).closest('.flex.h-full') as HTMLElement;
    expect(within(amelie).getByText(/^Agreed to get an invite at launch · /)).toBeInTheDocument();
    expect(within(amelie).getByText(/didn’t include the Terms/)).toBeInTheDocument();
    expect(within(amelie).getAllByText('Not opened')).toHaveLength(3);
    const tomas = within(section).getByRole('heading', { name: 'Tomás Oliveira dos Santos Pereira' }).closest('.flex.h-full') as HTMLElement;
    expect(within(tomas).getByText('No agreement recorded')).toBeInTheDocument();
    expect(within(tomas).queryByText(/^Agreed/)).not.toBeInTheDocument();
    // A region code is never shown as the place; the country by name.
    expect(within(tomas).getByText('São Paulo, São Paulo, Brazil')).toBeInTheDocument();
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
