/**
 * Independent Crews (Joey, Dec 2, 2026): the directory, a crew's page and its tabs, asking to join, starting a crew that
 * waits for the Super Admin's approval, Discover's two rows (hidden when empty), and the switch: off to start, when only
 * the Super Admin sees crews.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { visibleModules } from '@/core/modules/registry';
import { buildViewer } from '@/core/api/mockApi';
import { listChallengeEntries } from '@/core/challenges';
import { notificationText } from '@/features/notifications/NotificationsPage';
import type { AppNotification } from '@/core/types';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const on = () => adminStore.setModule('independent_crews', true);

describe('independent crews', () => {
  it('is hidden from members while off, everywhere; the Super Admin still sees it, with a note', { timeout: 20000 }, async () => {
    useSession.setState({ accountId: 'member' });
    expect(visibleModules(buildViewer('m-maya')).some((m) => m.id === 'crews')).toBe(false);
    renderAt('/crews');
    expect(await screen.findByText('Crews aren’t open yet', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText('Union Avenue Crew')).not.toBeInTheDocument();
    cleanup();
    renderAt('/discover');
    await screen.findByRole('heading', { level: 1, name: 'Discover' }, W).catch(() => null);
    expect(screen.queryByRole('heading', { name: 'indie crews near you' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'indie crews looking for you' })).not.toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'admin' });
    expect(visibleModules(buildViewer('m-joseph')).some((m) => m.id === 'crews')).toBe(true);
    renderAt('/crews');
    expect(await screen.findByText('indie crews are switched off, so only you can see them.', undefined, W)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Crews' }, W);
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Anywhere Post', 'Kings County Shorts', 'Union Avenue Crew']);
  });

  it('lists crews as cards with home base or Remote · Anywhere, Remote OK chips, and filters', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/crews');
    const list = await screen.findByRole('list', { name: 'Crews' }, W);
    expect(within(list).getAllByRole('heading')).toHaveLength(3);
    expect(within(list).getByText('Remote · Anywhere')).toBeInTheDocument();
    expect(within(list).getByText('Elizabeth, New Jersey')).toBeInTheDocument();
    const union = within(list).getByRole('list', { name: 'Open roles in Union Avenue Crew' });
    expect(within(union).getByText('Cinematographer')).toBeInTheDocument();
    expect(within(union).getAllByText('Remote OK')).toHaveLength(1);
    expect(within(list).getByRole('list', { name: 'Members of Union Avenue Crew' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start a crew' })).toHaveAttribute('href', '/crews/new');

    await user.type(screen.getByLabelText('Home base'), 'elizabeth');
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Crews' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Union Avenue Crew']));
    await user.clear(screen.getByLabelText('Home base'));
    await user.type(screen.getByLabelText('Crew name'), 'kings');
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Crews' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Kings County Shorts']));
    await user.clear(screen.getByLabelText('Crew name'));
    await user.click(screen.getByRole('button', { name: 'My crews' }));
    expect(await screen.findByText('No crews yet', undefined, W)).toBeInTheDocument();
  });

  it('shows a crew’s page: members by Joey’s role groups for everyone; a member asks to join', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/crews/union-avenue-crew');
    expect(await screen.findByRole('heading', { level: 1, name: 'Union Avenue Crew' }, W)).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Crew sections' });
    expect(within(tabs).getAllByRole('tab').map((x) => x.textContent)).toEqual(['Members', 'Projects & credits']);
    expect(screen.getByRole('heading', { name: 'Story & Direction' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Art Department' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Post-Production' })).not.toBeInTheDocument();
    expect(screen.getByText('Producer (Crew Lead)')).toBeInTheDocument();
    expect(screen.getAllByText('Co-lead').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Ask to join' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask to join Union Avenue Crew' }, W);
    expect(within(dialog).getByLabelText('The role you’d take')).toHaveValue('cinematographer');
    await user.click(within(dialog).getByLabelText('A guest, for one project or challenge'));
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText('Say which project or challenge a guest joins for.', undefined, W)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Guest for which project or challenge'), 'One Location, One Light');
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your request to join as Cinematographer is waiting.', undefined, W)).toBeInTheDocument();
  });

  it('gives the crew’s own members every tab, and the Producer the Joining tab', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/crews/kings-county-shorts');
    const tabs = await screen.findByRole('tablist', { name: 'Crew sections' }, W);
    expect(within(tabs).getAllByRole('tab').map((x) => x.textContent)).toEqual(['Members', 'Group', 'Projects & credits', 'Calendar', 'Gear', 'Crew area', 'Joining']);
    expect(screen.getByText('Guest: Winter short')).toBeInTheDocument();
    await user.click(within(tabs).getByRole('tab', { name: 'Group' }));
    expect(await screen.findByRole('link', { name: 'Open the Kings County Shorts group' }, W)).toHaveAttribute('href', '/spaces/crew-kings-county-shorts');
    await user.click(within(tabs).getByRole('tab', { name: 'Gear' }));
    expect(await screen.findByText('Blackmagic Pocket 6K', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out Blackmagic Pocket 6K' }));
    await user.type(screen.getByLabelText('For which project or challenge'), 'Winter short');
    await user.click(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);
    expect(await screen.findByText('Signed out to Joseph A. Eulo for Winter short', undefined, W)).toBeInTheDocument();
    await user.click(within(tabs).getByRole('tab', { name: 'Crew area' }));
    expect(await screen.findByText('Shared script folder', undefined, W)).toBeInTheDocument();
    await user.click(within(tabs).getByRole('tab', { name: 'Calendar' }));
    expect(await screen.findByRole('heading', { name: 'The next 14 days' }, W)).toBeInTheDocument();
    await user.click(within(tabs).getByRole('tab', { name: 'Joining' }));
    expect(await screen.findByRole('heading', { name: 'Invite a member' }, W)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Remote OK for Production Sound Mixer' })).not.toBeChecked();
  });

  it('starts a crew that waits for approval, and the Super Admin approves it in Admin', { timeout: 30000 }, async () => {
    on();
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/crews/new');
    await user.type(await screen.findByLabelText('Crew name', undefined, W), 'Brick City Camera Co.');
    await user.type(screen.getByLabelText('Home base'), 'Newark, NJ');
    await user.click(screen.getByLabelText('Both'));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('checkbox', { name: /^Remote OK for/ }));
    await user.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText('Sent for approval. You’ll get a notification when the Super Admin decides.', undefined, W)).toBeInTheDocument();
    expect(await screen.findByText('Waiting for approval', undefined, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Brick City Camera Co.' })).toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=crews');
    const panel = await screen.findByRole('region', { name: 'Crews to approve' }, W);
    expect(await within(panel).findByText('Brick City Camera Co.', undefined, W)).toBeInTheDocument();
    expect(within(panel).getByText('Hudson Line Films')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Approve Brick City Camera Co.' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Approved crews' })).getByText('Brick City Camera Co.')).toBeInTheDocument(), W);
    expect(adminStore.audit().map((a) => a.summary)).toContain('Approved the crew Brick City Camera Co.');
  });

  it('shows the two Discover rows only when they have crews, with Ask to join on the role that fits', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/discover');
    const near = await screen.findByRole('list', { name: 'indie crews near you' }, W);
    expect(within(near).getByText('Union Avenue Crew')).toBeInTheDocument();
    const forMe = screen.getByRole('list', { name: 'indie crews looking for you' });
    expect(within(forMe).getByText('Looking for: Cinematographer')).toBeInTheDocument();
    await user.click(within(forMe).getByRole('button', { name: 'Ask to join Union Avenue Crew' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask to join Union Avenue Crew' }, W);
    expect(within(dialog).getByLabelText('The role you’d take')).toHaveValue('cinematographer');
    cleanup();
    // Theo is in Philadelphia, an actor and director: no approved crew near him, and none looking for his roles.
    useSession.setState({ accountId: 'applicant' });
    renderAt('/discover');
    await screen.findByRole('heading', { level: 1, name: 'Discover' }, W).catch(() => null);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: 'indie crews near you' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'indie crews looking for you' })).not.toBeInTheDocument();
  });

  it('lets a crew’s Producer enter a challenge for the crew, and shows the crew on the entry', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/challenges/one-location-one-light');
    const enterAs = await screen.findByRole('group', { name: 'Enter as' }, W);
    expect(within(enterAs).getByLabelText('Myself')).toBeChecked();
    await user.click(within(enterAs).getByLabelText('The crew Kings County Shorts'));
    await user.type(screen.getByLabelText('Film title'), 'Window Seat');
    await user.type(screen.getByLabelText('Link to your film'), 'https://vimeo.com/76979871');
    await user.click(screen.getByRole('checkbox', { name: /I made this film/ }));
    await user.click(screen.getByRole('button', { name: 'Send entry' }));
    expect(await screen.findByText('Entry saved.', undefined, W)).toBeInTheDocument();
    const mine = (await listChallengeEntries(buildViewer('m-joseph'), 'ch-one-light')).find((e) => e.mine);
    expect(mine?.crew).toEqual({ id: 'crew-kings-county', slug: 'kings-county-shorts', name: 'Kings County Shorts' });
    cleanup();
    // A member who leads no crew sees no choice.
    useSession.setState({ accountId: 'member' });
    renderAt('/challenges/one-location-one-light');
    expect(await screen.findByRole('button', { name: 'Send entry' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Enter as' })).not.toBeInTheDocument();
  });

  it('words each crew notification', () => {
    const n = (detail: string) => ({ id: 'n1', kind: 'crew', detail, link: '/crews/x', createdAt: 'a', read: false, actor: { id: 'm-sam', handle: 'sam', displayName: 'Sam Whitlock', avatar: { from: '', to: '', alt: '' } } }) as unknown as AppNotification;
    expect(notificationText(n('approved'))).toBe('Your crew was approved. Its group is open.');
    expect(notificationText(n('request'))).toBe('Sam Whitlock asked to join your crew.');
    expect(notificationText(n('producer'))).toBe('Sam Whitlock made you the Producer of a crew.');
    expect(notificationText(n('something-new'))).toBe('There’s news from one of your crews.');
  });
});
