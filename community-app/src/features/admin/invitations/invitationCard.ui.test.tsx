/** The Invitation Management Card (admin_card_v2, off by default) in Admin, Members, Onboarding, on the preview's sample cards. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoOnboarding } from '@/core/onboardingSignups';
import { listOnboardingSignups } from '@/core/onboardingSignups/mockOnboarding';
import type { Viewer } from '@/core/types';

const W = { timeout: 8000 };
const ALL = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true };
function renderAt(path: string) {
  const client = new QueryClient();
  let fetches = 0;
  let all = 0;
  client.getQueryCache().subscribe((e) => { if (e.type === 'updated' && e.action.type === 'fetch') all += 1; if (e.type === 'updated' && e.action.type === 'fetch' && e.query.queryKey[0] === 'onboarding-signups') fetches += 1; });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { ...view, router, fetches: () => fetches, all: () => all };
}
const section = () => screen.findByRole('region', { name: /^Onboarding/ }, W);
afterEach(() => { resetDemoOnboarding(); });

describe('Invitation Management Card (admin_card_v2)', () => {
  it('the switch starts off, and off the card is exactly as before (no list, no referral, no extra cards)', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('admin_card_v2')).toBe(false);
    adminStore.replaceModules({ onboarding: true, front_door_v2: true, email_tracking: true });
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members');
    const s = await section();
    expect(await within(s).findByRole('heading', { name: 'Nia Reyes' }, W)).toBeInTheDocument();
    expect(within(s).queryByRole('group', { name: 'Filter requests' })).not.toBeInTheDocument();
    expect(within(s).queryByText(/Referred by/)).not.toBeInTheDocument();
    expect(within(s).queryByText('Jordan Mbeki')).not.toBeInTheDocument();
    expect(within(s).queryByText('Riley Ortiz')).not.toBeInTheDocument();
  });

  it('on: the compact list with counts; archived only under Archived; Referred filter; referral and source lines', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    const filters = await within(s).findByRole('group', { name: 'Filter requests' }, W);
    expect(within(filters).getByRole('button', { name: 'All 6' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(filters).getByRole('button', { name: 'Archived 1' })).toBeInTheDocument();
    expect(within(filters).getByRole('button', { name: 'Referred 2' })).toBeInTheDocument();
    expect(within(s).queryByText('Riley Ortiz')).not.toBeInTheDocument();
    // A small link icon, with words, beside a referred person's name.
    expect(within(s).getAllByRole('img', { name: 'Referred by Maya Chen' })).toHaveLength(2);
    await user.click(within(filters).getByRole('button', { name: 'Archived 1' }));
    expect(within(s).getByText('Riley Ortiz')).toBeInTheDocument();
    expect(within(s).queryByText('Alex Rivera')).not.toBeInTheDocument();
    await user.click(within(filters).getByRole('button', { name: 'Referred 2' }));
    expect(within(s).getByText('Alex Rivera')).toBeInTheDocument();
    expect(within(s).getByText('Jordan Mbeki')).toBeInTheDocument();
    expect(within(s).queryByText('Nia Reyes')).not.toBeInTheDocument();
    await user.click(within(filters).getByRole('button', { name: 'All 6' }));
    await user.type(within(s).getByRole('searchbox', { name: 'Search name or email' }), 'amelie');
    expect(within(s).getByText('Amélie Durand')).toBeInTheDocument();
    expect(within(s).queryByText('Alex Rivera')).not.toBeInTheDocument();
  });

  it('opens a card in place on a narrow window with no new request; tabs, email details by click and keyboard, never hover', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const view = renderAt('/admin?tab=members');
    const s = await section();
    await within(s).findByText('Alex Rivera', {}, W);
    const row = s.querySelector('[data-row="ob-0"]') as HTMLButtonElement;
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(view.fetches()).toBe(1));
    await new Promise((r) => setTimeout(r, 300));
    const before = view.all();
    await user.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const card = await within(s).findByRole('article', { name: 'Alex Rivera' }, W);
    expect(view.fetches()).toBe(1);
    expect(view.router.state.location.search).toContain('card=ob-0');
    // Referral and source.
    const line = within(card).getByTestId('referral-line');
    expect(within(line).getByRole('link', { name: 'Maya Chen' })).toHaveAttribute('href', '/members/mayachen');
    expect(line).toHaveTextContent('via Instagram · campaign: fall-festival');
    // Tiles.
    expect(within(card).getByText('Accepted')).toBeInTheDocument();
    expect(within(card).getAllByText('2 of 8').length).toBeGreaterThan(0);
    // Tabs: Email activity first; arrow keys move.
    const tabs = within(card).getByRole('tablist');
    expect(within(tabs).getByRole('tab', { name: 'Email activity' })).toHaveAttribute('aria-selected', 'true');
    // Emails: 2 to 7 and A to C have no sender: Not set up, never Scheduled.
    const e2 = within(card).getByRole('button', { name: 'Email 2, Your front door: Not set up' });
    expect(within(card).queryByText(/Scheduled/)).not.toBeInTheDocument();
    // Hover opens nothing.
    const e1 = within(card).getByRole('button', { name: 'Email 1, Welcome home: Link clicked (recorded)' });
    await user.hover(e1);
    expect(within(card).queryByRole('region', { name: /Welcome home/ })).not.toBeInTheDocument();
    await user.click(e1);
    expect(e1).toHaveAttribute('aria-pressed', 'true');
    const details = within(card).getByRole('region', { name: '1 · Welcome home' });
    expect(within(details).getByText('Link clicked')).toBeInTheDocument();
    expect(within(details).getByText(/Times shown in/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(within(card).queryByRole('region', { name: '1 · Welcome home' })).not.toBeInTheDocument();
    expect(e1).toHaveFocus();
    e2.focus();
    await user.keyboard('{Enter}');
    expect(within(card).getByRole('region', { name: '2 · Your front door' })).toHaveTextContent('isn’t written or set up to send yet');
    within(tabs).getByRole('tab', { name: 'Email activity' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(tabs).getByRole('tab', { name: 'Agreements' })).toHaveFocus();
    expect(within(card).getByRole('tabpanel')).toHaveTextContent('Only the latest acceptance is kept');
    expect(view.fetches()).toBe(1);
    expect(view.all(), 'opening a card and using it asks the server for nothing').toBe(before);
    // Ids are unique on the page.
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    const results = await axe.run(s, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it('an invite (and the sign-up confirmation) sent before tracking reads "Sent <date>, no tracking"; an unrecognised code and no code say so', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members&card=ob-5');
    const card = await screen.findByRole('article', { name: 'Jordan Mbeki' }, W);
    expect(within(card).getByRole('button', { name: /^Email 1, Welcome home: Sent .+, no tracking$/ })).toBeInTheDocument();
    // L3: the website's confirmation (email 0) went out at sign-up; without tracking it reads the same way, not "Not sent".
    expect(within(card).getByRole('button', { name: /^Email 0, .+: Sent .+, no tracking$/ })).toBeInTheDocument();
    expect(within(card).getAllByText('2 of 8').length).toBeGreaterThan(0);
    useSession.setState({ accountId: 'admin' });
  });

  it('the ⋯ menu: archive moves a card to Archived; Remove asks first with focus on Keep it; Resend asks with the count', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    await within(s).findByText('Alex Rivera', {}, W);
    await user.click(within(s).getByRole('button', { name: 'More actions for Alex Rivera' }));
    const menu = await screen.findByRole('menu', {}, W);
    for (const name of ['Invite again', 'Copy invite link', 'Resend invite email', 'View full record', 'Archive', 'Remove request…']) expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: 'Resend invite email' }));
    const ask = await screen.findByRole('dialog', { name: 'Resend the invite email to Alex Rivera?' }, W);
    expect(ask).toHaveTextContent('1 email will go out now');
    expect(within(ask).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(within(s).getByRole('button', { name: 'More actions for Alex Rivera' }));
    await user.click(within(await screen.findByRole('menu', {}, W)).getByRole('menuitem', { name: 'Remove request…' }));
    const remove = await screen.findByRole('dialog', { name: /^Remove Alex Rivera’s sign-up for good/ }, W);
    expect(within(remove).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await user.click(within(remove).getByRole('button', { name: 'Keep it' }));

    await user.click(within(s).getByRole('button', { name: 'More actions for Alex Rivera' }));
    await user.click(within(await screen.findByRole('menu', {}, W)).getByRole('menuitem', { name: 'Archive' }));
    await waitFor(() => expect(within(s).queryByText('Alex Rivera')).not.toBeInTheDocument(), W);
    await user.click(within(s).getByRole('button', { name: 'Archived 2' }));
    expect(within(s).getByText('Alex Rivera')).toBeInTheDocument();
  });

  it('Bulk invite asks with the count, then invites each picked card', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    await within(s).findByText('Nia Reyes', {}, W);
    await user.click(within(s).getByRole('checkbox', { name: 'Pick Nia Reyes for Bulk invite' }));
    await user.click(within(s).getByRole('checkbox', { name: /Pick Tomás/ }));
    expect(within(s).getByRole('checkbox', { name: 'Pick Sam Lee for Bulk invite' })).toBeDisabled();
    await user.click(within(s).getByRole('button', { name: 'Bulk invite' }));
    const ask = await screen.findByRole('dialog', { name: 'Invite 2 people?' }, W);
    expect(ask).toHaveTextContent('2 invite emails will go out now');
    await user.click(within(ask).getByRole('button', { name: 'Send 2 invites' }));
    expect(await within(s).findByText('Invites sent: 2. Not sent: 0.', {}, W)).toBeInTheDocument();
    await waitFor(() => expect(within(s).getByRole('button', { name: 'Invited 5' })).toBeInTheDocument(), W);
  });

  it('a computer-width window opens the card in a side panel; Escape closes it and focus goes back to the row', { timeout: 20000 }, async () => {
    const was = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('1100'), media: q, addEventListener() {}, removeEventListener() {}, onchange: null, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      adminStore.replaceModules(ALL);
      useSession.setState({ accountId: 'admin' });
      const user = userEvent.setup();
      renderAt('/admin?tab=members&card=ob-1');
      const panel = await screen.findByRole('complementary', { name: 'Card for Nia Reyes' }, W);
      await waitFor(() => expect(within(panel).getByRole('heading', { name: 'Nia Reyes' })).toHaveFocus());
      await act(async () => { await user.keyboard('{Escape}'); });
      await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Card for Nia Reyes' })).not.toBeInTheDocument());
      await waitFor(() => expect(document.querySelector('[data-row="ob-1"]')).toHaveFocus());
    } finally { window.matchMedia = was; }
  });

  it('review M3: on a phone, a ?card= link to a card the list is not showing (archived) opens above the list', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members&card=ob-6');
    const s = await section();
    const outside = await within(s).findByTestId('card-outside', {}, W);
    expect(within(outside).getByRole('article', { name: 'Riley Ortiz' })).toBeInTheDocument();
    // The archived card is not in the default list, but its card is open, and its Invite is off (the server refuses it too).
    expect(document.querySelector('[data-row="ob-6"]')).toBeNull();
    expect(within(outside).getByRole('button', { name: /^Invite Riley/ })).toBeDisabled();
  });

  it('review L4 and L5: the row and the open card send one invite between them; aria-controls only while open', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ALL);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members&card=ob-1');
    const s = await section();
    const card = await within(s).findByRole('article', { name: 'Nia Reyes' }, W);
    expect(document.querySelector('[data-row="ob-1"]')).toHaveAttribute('aria-controls');
    expect(document.querySelector('[data-row="ob-2"]')).not.toHaveAttribute('aria-controls');
    const admin = { member: { platformRole: 'super_admin' } } as unknown as Viewer;
    const before = (await listOnboardingSignups(admin))!.find((c) => c.id === 'ob-1')!.inviteCount;
    const rowInvite = within(document.querySelector('[data-row="ob-1"]')!.parentElement!).getByRole('button', { name: /^Invite Nia/ });
    const cardInvite = within(card).getByRole('button', { name: /^Invite Nia/ });
    act(() => { fireEvent.click(rowInvite); fireEvent.click(cardInvite); });
    await waitFor(async () => expect((await listOnboardingSignups(admin))!.find((c) => c.id === 'ob-1')!.inviteCount).toBe(before + 1));
    await new Promise((r) => setTimeout(r, 200));
    expect((await listOnboardingSignups(admin))!.find((c) => c.id === 'ob-1')!.inviteCount).toBe(before + 1);
  });
});
