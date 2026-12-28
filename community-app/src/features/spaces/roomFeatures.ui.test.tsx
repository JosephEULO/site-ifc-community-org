import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, ROOM_FEATURE_IDS } from '@/core/api/adminStore';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const turnOn = (spaceId: string, ...ids: (typeof ROOM_FEATURE_IDS)[number][]) => ids.forEach((id) => adminStore.setSpaceModule(spaceId, id, true));

// Room features (Joey, Nov 29, 2026: "Can you do all of this"): each one its own per-Room switch, off until turned on.
describe('Room features', () => {
  it('are all off in a Room until a Super Admin turns them on, one Room at a time', async () => {
    useSession.setState({ accountId: 'member' }); // Maya, in Crew Call
    renderAt('/spaces/crew-call');
    await screen.findByRole('tab', { name: 'Activity' });
    for (const name of ['Resources', 'Rough Cuts', 'Challenges', 'Casting & Jobs', 'Live', 'Room Chat', 'Showcase']) {
      expect(screen.queryByRole('tab', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Pinned by the moderators')).not.toBeInTheDocument();
  });

  it('shows each tab once its switch is on, with ids that work for names with spaces', async () => {
    turnOn('space-crew', 'resources', 'rough_cuts', 'challenges', 'casting_jobs', 'live', 'room_chat', 'showcase');
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call');
    const tab = await screen.findByRole('tab', { name: 'Rough Cuts' });
    expect(tab.id).toBe('tab-Rough-Cuts');
    await user.click(tab);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'tab-Rough-Cuts');
    expect(await screen.findByRole('heading', { name: 'Rough Cuts', level: 2 })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Casting & Jobs' }));
    expect(await screen.findByText('No departments picked yet')).toBeInTheDocument();
    // Another Room keeps its tabs as they were.
    expect(adminStore.isSpaceModuleOn('space-writers', 'rough_cuts')).toBe(false);
  });

  it('the Super Admin pins a welcome that members then see at the top of Activity', async () => {
    turnOn('space-crew', 'welcome');
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const first = renderAt('/spaces/crew-call');
    await user.click(await screen.findByRole('button', { name: 'Write a welcome' }));
    await user.type(screen.getByRole('textbox', { name: /welcome to crew call/i }), 'Crew up here. Post your kit list.');
    await user.click(screen.getByRole('button', { name: 'Save welcome' }));
    expect(await screen.findByText('Crew up here. Post your kit list.')).toBeInTheDocument();
    first.dispose();
    document.body.innerHTML = '';

    useSession.setState({ accountId: 'member' });
    renderAt('/spaces/crew-call');
    expect(await screen.findByText('Crew up here. Post your kit list.')).toBeInTheDocument();
    expect(screen.getByText('Pinned by the moderators')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit welcome' })).not.toBeInTheDocument();
  });

  it('Casting & Jobs lists open jobs in the departments the Room picked', async () => {
    turnOn('space-crew', 'casting_jobs');
    adminStore.setSpaceSettings('space-crew', { jobDepartments: ['Sound'] });
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call');
    await user.click(await screen.findByRole('tab', { name: 'Casting & Jobs' }));
    expect(await screen.findByRole('link', { name: 'Production sound mixer, 2 days' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Gaffer for a 3-day short' })).not.toBeInTheDocument();
  });

  it('Room Chat: members post, and the Room’s chat stays its own', async () => {
    turnOn('space-crew', 'room_chat');
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call');
    await user.click(await screen.findByRole('tab', { name: 'Room Chat' }));
    await user.type(await screen.findByRole('textbox', { name: 'Message Crew Call' }), 'Anyone free for a 2-day shoot?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    const list = await screen.findByRole('list', { name: 'Messages in Crew Call' });
    expect(within(list).getByText('Anyone free for a 2-day shoot?')).toBeInTheDocument();
  });

  it('Admin, Modules, Per Room shows the Room features as their own group of switches', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=modules');
    const card = await screen.findByRole('region', { name: 'Per Room' });
    expect(within(card).queryByRole('switch', { name: 'Room Chat in Crew Call' })).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Room features' }));
    const sw = within(card).getByRole('switch', { name: 'Room Chat in Crew Call' });
    expect(sw).not.toBeChecked();
    expect(within(card).queryByRole('switch', { name: 'Activity in Crew Call' })).not.toBeInTheDocument();
  });
});
