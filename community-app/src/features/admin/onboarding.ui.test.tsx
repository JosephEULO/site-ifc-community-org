/** Admin, Members, Onboarding (file 67): the public site's sign-up cards, an Invite button and a copyable invite link. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoOnboarding } from '@/core/onboardingSignups';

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

  it('approve_after_signup: the waiting card says so and has Approve, only while the switch is on', { timeout: 30000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    adminStore.replaceModules({ onboarding: true });
    const before = renderAt('/admin?tab=members');
    const off = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    expect(await within(off).findByRole('heading', { name: 'Amélie Durand' }, W)).toBeInTheDocument();
    expect(within(off).queryByText('Waiting for your OK')).toBeNull();
    expect(within(off).queryByRole('button', { name: /^Approve/ })).toBeNull();
    before.unmount();

    const on = { onboarding: true, finish_signup_first: true, approve_after_signup: true };
    const user = userEvent.setup();
    for (const look of [{}, { front_door_v2: true, email_tracking: true, admin_card_v2: true }]) {
      resetDemoOnboarding();
      adminStore.replaceModules({ ...on, ...look });
      const view = renderAt('/admin?tab=members');
      const section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
      expect((await within(section).findAllByText('Waiting for your OK', {}, W)).length).toBeGreaterThan(0);
      const row = section.querySelector<HTMLElement>('button[data-row="ob-3"]');
      if (row) await user.click(row);
      await user.click((await within(section).findAllByRole('button', { name: 'Approve Amélie Durand' }, W))[0]!);
      expect((await within(section).findAllByText('admin_card_v2' in look ? 'Approved. Amélie Durand has been emailed the join link.' : 'Approved', {}, W)).length).toBeGreaterThan(0);
      await waitFor(() => expect(within(section).queryByText('Waiting for your OK')).toBeNull());
      view.unmount();
    }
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
  it('shows one envelope per sign-up email, coloured by what happened, with a panel (email_tracking)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const off = renderAt('/admin?tab=members');
    let section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    await within(section).findByRole('heading', { name: 'Alex Rivera' }, W);
    expect(within(section).queryByText('Emails')).not.toBeInTheDocument();
    expect(within(section).queryByRole('group', { name: /^Sign-up emails/ })).not.toBeInTheDocument();
    off.unmount();

    adminStore.replaceModules({ onboarding: true, email_tracking: true });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    const row = (await within(section).findByRole('group', { name: 'Sign-up emails for Alex Rivera' }, W)).parentElement as HTMLElement;
    const buttons = within(row).getAllByRole('button');
    // 0 to 7, the divider, then A to C.
    expect(buttons.map((b) => b.dataset.mail)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C']);
    const status = Object.fromEntries(buttons.map((b) => [b.dataset.mail, b.dataset.status]));
    expect(status).toMatchObject({ 0: 'clicked', 1: 'clicked', 2: 'scheduled', 7: 'scheduled', A: 'none', C: 'none' });
    const welcome = within(row).getByRole('button', { name: 'Email 1, Welcome home: Clicked' });
    expect(welcome).toHaveStyle({ borderColor: '#3ecf6e' });
    expect(within(row).getByRole('button', { name: 'Email 2, Your front door: Scheduled, not sent yet' })).toHaveStyle({ borderStyle: 'dashed' });
    expect(within(row).getByRole('button', { name: 'Email A, You earned points: Not sent' })).toHaveStyle({ opacity: '0.35' });
    // A to C are their own list, after the divider.
    expect(within(within(row).getByRole('list', { name: 'Sent when something happens' })).getAllByRole('button').map((b) => b.dataset.mail)).toEqual(['A', 'B', 'C']);

    // A disclosure: focus alone opens nothing; Enter opens the panel (a region named by its heading), Escape closes it
    // and keeps focus on the envelope, Space opens it again and a second Space closes it.
    expect(welcome).toHaveAttribute('aria-expanded', 'false');
    welcome.focus();
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    const panel = within(row).getByRole('region', { name: '1 · Welcome home' });
    expect(welcome).toHaveAttribute('aria-expanded', 'true');
    expect(welcome).toHaveAttribute('aria-controls', panel.id);
    expect(within(panel).getByText('Sent with the invite')).toBeInTheDocument();
    expect(within(panel).getByText('Sent')).toBeInTheDocument();
    expect(within(panel).getByText('Delivered')).toBeInTheDocument();
    expect(within(panel).getByText(/^Once · /)).toBeInTheDocument();
    expect(within(panel).getByText(/^example\.test\/join · /)).toBeInTheDocument();
    expect(within(panel).getByText('Opens can be counted automatically by Apple Mail; clicks are the reliable signal.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();
    expect(welcome).toHaveFocus();
    expect(welcome).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard(' ');
    expect(within(row).getByRole('region', { name: '1 · Welcome home' })).toBeInTheDocument();
    await user.keyboard(' ');
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();

    // A pure disclosure: a mouse resting on an envelope opens nothing.
    const four = within(row).getByRole('button', { name: /^Email 4, How to earn your year/ });
    await user.hover(four);
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();
    expect(four).toHaveAttribute('aria-expanded', 'false');
    await user.unhover(four);

    // Escape pressed outside the row (focus on another control on the page) is left alone: the panel stays and focus
    // stays where it was. Escape from inside the panel closes it and puts focus back on the envelope.
    await user.click(four);
    const panel4 = within(row).getByRole('region', { name: '4 · How to earn your year' });
    const elsewhere = within(section).getAllByRole('button').find((b) => !row.contains(b)) as HTMLElement;
    elsewhere.focus();
    await user.keyboard('{Escape}');
    expect(within(row).getByRole('region', { name: '4 · How to earn your year' })).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
    panel4.tabIndex = -1;
    panel4.focus();
    await user.keyboard('{Escape}');
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();
    expect(four).toHaveFocus();

    // Safari for Mac: a mouse click doesn't focus the button. Opened by a click that doesn't focus (fireEvent), the
    // envelope takes focus itself, so Escape still closes the panel.
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(four);
    expect(within(row).getByRole('region', { name: '4 · How to earn your year' })).toBeInTheDocument();
    expect(four).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(within(row).queryByRole('region')).not.toBeInTheDocument();

    // A click (or tap) keeps it open; colours on the other cards: delivered, opened, bounced.
    await user.click(within(row).getByRole('button', { name: /^Email 3, Find your people/ }));
    expect(within(within(row).getByRole('region', { name: '3 · Find your people' })).getByText('Day 4 email')).toBeInTheDocument();
    const amelie = within(section).getByRole('group', { name: 'Sign-up emails for Amélie Durand' });
    expect(within(amelie).getByRole('button', { name: 'Email 1, Welcome home: Opened' })).toHaveStyle({ borderColor: '#fcc01a' });
    expect(within(amelie).getByRole('button', { name: 'Email 2, Your front door: Delivered' })).toHaveStyle({ borderColor: '#8ab4f8' });
    const nia = within(section).getByRole('group', { name: 'Sign-up emails for Nia Reyes' });
    expect(within(nia).getByRole('button', { name: 'Email 0, Sign-up confirmation: Bounced' })).toHaveStyle({ borderColor: '#e5484d' });
  });
  it('shows each card’s avatar: the joined member’s picture, else the card photo, else initials (front_door_v2)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    const off = renderAt('/admin?tab=members');
    let section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    await within(section).findByRole('heading', { name: 'Alex Rivera' }, W);
    expect(section.querySelector('[data-avatar]')).toBeNull();
    off.unmount();

    adminStore.replaceModules({ onboarding: true, front_door_v2: true });
    renderAt('/admin?tab=members');
    section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
    const cardOf = async (name: string) => (await within(section).findByRole('heading', { name }, W)).closest('.flex.h-full') as HTMLElement;
    // Not joined, no photo: initials in the member avatar shape.
    const alex = (await cardOf('Alex Rivera')).querySelector('[data-avatar]') as HTMLElement;
    expect(alex.dataset.avatar).toBe('initials');
    expect(alex.textContent).toContain('AR');
    expect(alex.querySelector('.rounded-\\[22\\%\\]')).not.toBeNull();
    // Joined: the member's own community picture, same shape.
    const sam = (await cardOf('Sam Lee')).querySelector('[data-avatar]') as HTMLElement;
    expect(sam.dataset.avatar).toBe('member');
    expect(sam.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(sam.querySelector('.rounded-\\[22\\%\\]')).not.toBeNull();
  });

  it('loads the website card’s photo only when the card scrolls into view (as a blob, never by its storage key)', { timeout: 20000 }, async () => {
    const make = vi.fn(() => 'blob:test/nia');
    const had = URL.createObjectURL;
    // jsdom has no object URLs; revoke stays a no-op so the section can let go of the photo when the test unmounts it.
    Object.assign(URL, { createObjectURL: make, revokeObjectURL: URL.revokeObjectURL ?? vi.fn() });
    const watched: { cb: IntersectionObserverCallback; el?: Element }[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) { this.cb = cb; }
      observe(el: Element) { watched.push({ cb: this.cb, el }); }
      disconnect() { /* nothing to free */ }
    });
    try {
      adminStore.replaceModules({ onboarding: true, front_door_v2: true });
      useSession.setState({ accountId: 'admin' });
      renderAt('/admin?tab=members');
      const section = await screen.findByRole('region', { name: /^Onboarding/ }, W);
      const nia = (await within(section).findByRole('heading', { name: 'Nia Reyes' }, W)).closest('.flex.h-full') as HTMLElement;
      const box = nia.querySelector('[data-avatar]') as HTMLElement;
      await new Promise((r) => setTimeout(r, 50));
      // Not on screen yet: nothing asked for, initials shown.
      expect(make).not.toHaveBeenCalled();
      expect(box.dataset.avatar).toBe('initials');
      const w = watched.find((x) => x.el === box)!;
      w.cb([{ isIntersecting: true, target: box } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
      await waitFor(() => expect(nia.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toBe('photo'), W);
      expect(nia.querySelector('[data-avatar] img')?.getAttribute('src')).toBe('blob:test/nia');
      expect(make).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      Object.assign(URL, { createObjectURL: had });
    }
  });

});
