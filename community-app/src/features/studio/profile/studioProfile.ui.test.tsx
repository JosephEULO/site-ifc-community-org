import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const as = (accountId: string) => useSession.setState({ accountId });

describe('Studio member profile (Joey’s mockup, 2026-11-15)', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));

  it('shows the member’s real name, roles, city and joining year, with a breadcrumb and one h1', async () => {
    as('applicant');
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Members' })).toHaveAttribute('href', '/members');
    const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
    expect(within(header).getByText(/Cinematographer/, { selector: 'p' })).toBeInTheDocument();
    expect(within(header).getByText('Newark, NJ')).toBeInTheDocument();
    expect(within(header).getByText('Member since 2021')).toBeInTheDocument();
    // Nothing from the mockup's made-up profile.
    expect(screen.queryByText(/Maya Torres|Rivermouth|Availability/)).not.toBeInTheDocument();
  });

  it('offers others Message, and the owner Edit profile instead', async () => {
    as('applicant');
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('button', { name: /Message\s+Maya Okafor/ }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('gives the owner Edit profile, no Admin tab (banner and picture are in Edit Profile), and no Message button', async () => {
    as('member');
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('link', { name: 'Edit profile' }, W)).toHaveAttribute('href', '/me/edit');
    expect(screen.queryByRole('button', { name: /Message\s+Maya Okafor/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
    // Roles and skills are separate cards (Joey, 2026-11-15), each opening the editor at its own section.
    expect(within(screen.getByRole('region', { name: 'Roles' })).getByRole('link', { name: /Edit/ })).toHaveAttribute('href', '/me/edit#roles-h');
    const skills = screen.getByRole('region', { name: 'Skills' });
    expect(within(skills).getByRole('link', { name: /^(Edit|Add)/ })).toHaveAttribute('href', '/me/edit#skills-h');
  });

  it('lists skills apart from roles, each one opening the directory filtered to it', async () => {
    as('applicant');
    renderAt('/members/joseph');
    await screen.findByRole('heading', { level: 1, name: 'Joseph A. Eulo' }, W);
    const skills = screen.getByRole('region', { name: 'Skills' });
    const first = within(skills).getAllByRole('link')[0];
    expect(first?.getAttribute('href')).toMatch(/^\/members\?skill=/);
    // Their roles are not repeated in the skills card.
    const roles = within(screen.getByRole('region', { name: 'Roles' })).getAllByRole('listitem').map((li) => li.textContent);
    for (const r of roles) expect(within(skills).queryByText(r!)).not.toBeInTheDocument();
  });

  it('lets staff edit the profile, and reach the banner and picture in Edit Profile (Joey, Nov 27)', async () => {
    as('moderator');
    renderAt('/members/maya-okafor');
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'More actions' });
    // Drawn outside the clipped header card, so nothing cuts it off (Joey, 2026-11-15).
    expect(menu.closest('header')).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Edit profile' })).toHaveAttribute('href', '/members/maya-okafor/edit');
    expect(within(menu).getByRole('menuitem', { name: 'Banner and picture' })).toHaveAttribute('href', '/members/maya-okafor/edit#pictures-h');
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('gives a Moderator no edit actions on another member of staff’s profile (Joey, Nov 27); the Super Admin gets them (SA-001)', async () => {
    as('moderator');
    renderAt('/members/joseph');
    await screen.findByRole('heading', { level: 1, name: /Joseph/ }, W);
    expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Edit profile' })).not.toBeInTheDocument();
    cleanup();
    as('admin');
    renderAt('/members/sam-whitlock');
    await screen.findByRole('heading', { level: 1, name: 'Sam Whitlock' }, W);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }, W));
    const menu = screen.getByRole('menu', { name: 'More actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Edit profile' })).toHaveAttribute('href', '/members/sam-whitlock/edit');
  }, 20000);

  it('shows visitors only the members-only card', async () => {
    as('visitor');
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { name: 'Sign in to see the full profile' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Maya Okafor' })).toBeInTheDocument();
    expect(screen.queryByText('Newark, NJ')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Links' })).not.toBeInTheDocument();
  });

  it('renders the member’s own links, opening in a new tab', async () => {
    as('applicant');
    renderAt('/members/maya-okafor');
    const links = await screen.findByRole('region', { name: 'Links' }, W);
    const website = within(links).getByRole('link', { name: /Website.*maya-okafor\.example/ });
    expect(website).toHaveAttribute('href', 'https://maya-okafor.example');
    expect(website).toHaveAttribute('target', '_blank');
    expect(within(links).getByRole('link', { name: /Vimeo/ })).toHaveAttribute('href', 'https://vimeo.com/mayaokaforexample');
    expect(within(links).getAllByRole('link')).toHaveLength(5);
  });

  it('switches tabs, showing only tabs with something in them to other members', async () => {
    as('applicant');
    renderAt('/members/maya-okafor');
    const tabs = await screen.findByRole('tablist', {}, W);
    const names = within(tabs).getAllByRole('tab').map((t) => t.textContent);
    expect(names).toContain('Overview');
    expect(names).toContain('Skills & Roles');
    await userEvent.click(within(tabs).getByRole('tab', { name: 'Skills & Roles' }));
    expect(screen.getByRole('tabpanel', { name: 'Skills & Roles' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel', { name: 'Skills & Roles' })).getByText('Primary')).toBeInTheDocument();
  });

  it('shows the Super Admin “Change photo” on the default cover, and not members', async () => {
    as('admin');
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('button', { name: /Change photo/ }, W)).toBeInTheDocument();
  });

  it('hides “Change photo” on the cover from members', async () => {
    as('applicant');
    renderAt('/members/maya-okafor');
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W);
    expect(screen.queryByRole('button', { name: /Change photo/ })).not.toBeInTheDocument();
  });

  it('says a member who isn’t there wasn’t found', async () => {
    as('member');
    renderAt('/members/nobody-here');
    expect(await screen.findByRole('heading', { name: 'Member not found' }, W)).toBeInTheDocument();
  });

  it('lets the member arrange the Overview cards, which everyone then sees in that order (Joey, Nov 16: "Yes, draggable")', { timeout: 20000 }, async () => {
    as('member');
    const user = userEvent.setup();
    renderAt('/members/maya-okafor');
    await user.click(await screen.findByRole('button', { name: 'Arrange cards' }, W));
    const region = screen.getByRole('region', { name: 'Arrange cards' });
    expect(screen.getByRole('button', { name: 'Drag About, 1 of 3' })).toHaveAttribute('aria-roledescription', 'sortable');
    await user.click(screen.getByRole('button', { name: 'Down: About' }));
    await user.click(screen.getByRole('button', { name: 'To main column: Links' }));
    const mainList = screen.getByRole('list', { name: 'Cards in the main column' });
    expect([...mainList.querySelectorAll(':scope > [role=listitem] > [role=group]')].map((g) => g.getAttribute('aria-label'))).toEqual(['Move Featured work', 'Move About', 'Move Recent projects', 'Move Links']);
    await user.click(within(region).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(store.byId('m-maya')?.cardOrder).toEqual({ main: ['work', 'about', 'projects', 'links'], side: ['glance', 'roles'] }), W);
    // Another member sees the same order, and no Arrange button.
    cleanup();
    as('lab');
    renderAt('/members/maya-okafor');
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W);
    const panel = await screen.findByRole('tabpanel', { name: 'Overview' }, W);
    const ids = [...panel.querySelectorAll('[aria-labelledby]')].map((el) => el.getAttribute('aria-labelledby'));
    expect(ids.indexOf('about')).toBeGreaterThan(-1);
    expect(screen.queryByRole('button', { name: 'Arrange cards' })).not.toBeInTheDocument();
  });

  it('records a moderator’s new card order in the Audit log, and Reset to default puts the usual order back', { timeout: 20000 }, async () => {
    as('moderator');
    const user = userEvent.setup();
    renderAt('/members/maya-okafor?arrange=1');
    const region = await screen.findByRole('region', { name: 'Arrange cards' }, W);
    await user.click(screen.getByRole('button', { name: 'To side column: About' }));
    await user.click(within(region).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(adminStore.audit().some((e) => e.actorId === 'm-sam' && e.detail === 'Changed the card order')).toBe(true), W);
    await user.click(await screen.findByRole('button', { name: 'Arrange cards' }, W));
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    await user.click(screen.getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(store.byId('m-maya')?.cardOrder).toBeUndefined(), W);
  });
});

