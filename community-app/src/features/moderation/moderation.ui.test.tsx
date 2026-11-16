import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { addComment, buildViewer, createPost, createSpaceInvite, reportContent } from '@/core/api/mockApi';
import { communityStore } from '@/core/api/communityStore';

// Radix menus measure themselves; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, label: string) {
  const trigger = await screen.findByRole('button', { name: label });
  trigger.focus();
  await user.keyboard('{Enter}');
  return screen.findByRole('menu');
}

describe('reporting a post', () => {
  it('a member reports a post from its menu, with a reason', async () => {
    useSession.setState({ accountId: 'member' }); // Maya
    const user = userEvent.setup();
    renderAt('/posts/p5'); // Nia's post
    const menu = await openMenu(user, "Options for Nia Brooks's post");
    await user.click(within(menu).getByRole('menuitem', { name: 'Report post' }));
    const dialog = await screen.findByRole('dialog', { name: 'Report this post' });
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Pick a reason.');
    await user.click(within(dialog).getByRole('radio', { name: /Spam or scam/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByRole('dialog', { name: 'Thanks for telling us' })).toBeInTheDocument();
    expect(communityStore.reports()).toMatchObject([{ postId: 'p5', reporterId: 'm-maya', reason: 'spam' }]);
  });

  it('never offers to report your own post', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/posts/p1'); // Maya's own post
    const menu = await openMenu(user, "Options for Maya Okafor's post");
    expect(within(menu).queryByRole('menuitem', { name: 'Report post' })).not.toBeInTheDocument();
  });
});

describe('the moderation queue', () => {
  it('a moderator hides a reported post, and the reporter hears about it', async () => {
    await reportContent(buildViewer('m-theo'), { postId: 'p5', reason: 'copyright', note: 'This is my coat design' });
    useSession.setState({ accountId: 'moderator' }); // Sam
    const user = userEvent.setup();
    renderAt('/moderation');
    expect(await screen.findByRole('heading', { name: 'Moderation queue' })).toBeInTheDocument();
    expect(screen.getByText('“This is my coat design”')).toBeInTheDocument();
    expect(screen.getByText('Someone else’s work without permission')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide post' }));
    expect(await screen.findByText('No open reports right now.')).toBeInTheDocument();
    expect(communityStore.notifications('m-theo')).toMatchObject([{ kind: 'report_outcome', outcome: 'hidden' }]);
  });

  it('is for moderators only, and only they see it in the menu', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/moderation');
    expect(await screen.findByRole('heading', { name: 'Moderators only' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Moderation/ })).not.toBeInTheDocument();
  });
});

describe('notifications', () => {
  it('the bell counts unread notices; the page lists them and marks them read', async () => {
    await addComment(buildViewer('m-rosa'), 'p1', 'Lovely light');
    await createPost(buildViewer('m-rosa'), { body: 'Shot with @maya-okafor today', audience: 'members' });
    useSession.setState({ accountId: 'member' }); // Maya
    const user = userEvent.setup();
    renderAt('/');
    await user.click(await screen.findByRole('link', { name: 'Notifications, 2 unread' }));
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByText(/Rosa Delgado tagged you in a post/)).toBeInTheDocument();
    expect(screen.getByText(/Rosa Delgado commented on your post/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByText(/You’re all caught up/)).toBeInTheDocument();
  });

  it('visitors have no bell', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
  });
});

describe('removing your tag', () => {
  it('the tagged member removes their tag from the post’s menu, and the handle stops linking', async () => {
    const made = await createPost(buildViewer('m-rosa'), { body: 'Shot with @maya-okafor today', audience: 'members' });
    if (!made.ok) throw new Error('no post');
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt(`/posts/${made.value.id}`);
    expect(await screen.findByRole('link', { name: '@maya-okafor' })).toBeInTheDocument();
    const menu = await openMenu(user, "Options for Rosa Delgado's post");
    await user.click(within(menu).getByRole('menuitem', { name: 'Remove my tag' }));
    expect(await screen.findByText(/Shot with @maya-okafor today/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '@maya-okafor' })).not.toBeInTheDocument();
  });
});

describe('Space invite links', () => {
  it('a Space moderator makes a link, and a member who isn’t in the Space joins through it', async () => {
    useSession.setState({ accountId: 'moderator' }); // Sam moderates Crew Call
    const user = userEvent.setup();
    const router = renderAt('/spaces/crew-call');
    await user.click(await screen.findByRole('tab', { name: 'Invites' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Works for' }), '7');
    await user.clear(screen.getByRole('spinbutton', { name: 'Number of people' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Number of people' }), '3');
    await user.click(screen.getByRole('button', { name: 'Make a link' }));
    const field = await screen.findByRole('textbox', { name: /Your new link/ });
    const token = (field as HTMLInputElement).value.split('/invite/')[1]!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await screen.findByText(/0 of 3 joined/)).toBeInTheDocument();

    act(() => useSession.setState({ accountId: 'applicant' })); // Theo, not in Crew Call
    await act(() => router.navigate(`/invite/${token}`));
    await user.click(await screen.findByRole('button', { name: 'Join Crew Call' }));
    expect(await screen.findByRole('heading', { name: 'Crew Call', level: 1 })).toBeInTheDocument();
    expect(buildViewer('m-theo').spaceIds).toContain('space-crew');
  });

  it('a link that no longer works says why, and the Invites tab is for moderators only', async () => {
    const made = await createSpaceInvite(buildViewer('m-joseph'), 'space-ocean-city', { days: 14, maxUses: 1 });
    if (!made.ok) throw new Error('no link');
    useSession.setState({ accountId: 'member' });
    const router = renderAt('/invite/not-a-code');
    expect(await screen.findByText('This invite link isn’t valid. Check that you copied all of it.')).toBeInTheDocument();
    await act(() => router.navigate('/spaces/crew-call'));
    await screen.findByRole('tab', { name: 'Activity' });
    expect(screen.queryByRole('tab', { name: 'Invites' })).not.toBeInTheDocument();
  });
});

describe('reporting a project (Joey, Nov 16)', () => {
  it('hides a reported project from everyone but its owner and moderators until a moderator leaves it up', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa
    const user = userEvent.setup();
    const router = renderAt('/projects/pr4');
    await screen.findByRole('heading', { name: 'The Answering Machine', level: 1 }, { timeout: 8000 });
    await user.click(screen.getByRole('button', { name: 'Report project' }));
    const dialog = await screen.findByRole('dialog', { name: 'Report this project' });
    await user.click(within(dialog).getByRole('radio', { name: /Spam/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    const thanks = await screen.findByRole('dialog', { name: 'Thanks for telling us' });
    expect(thanks).toHaveTextContent(/only its owner and moderators can see it/);
    await user.click(within(thanks).getByRole('button', { name: 'Done' }));
    await screen.findByRole('heading', { name: /Projects/ }, { timeout: 8000 });
    expect(router.state.location.pathname).toBe('/projects');
    await act(() => router.navigate('/projects/pr4'));
    expect(await screen.findByText(/This project isn’t here/, {}, { timeout: 8000 })).toBeInTheDocument();

    // A moderator sees it, with a note, and leaves it up from the queue.
    act(() => useSession.setState({ accountId: 'moderator' }));
    await act(() => router.navigate('/moderation'));
    const section = await screen.findByRole('region', { name: 'Reported projects' }, { timeout: 8000 });
    expect(within(section).getByRole('link', { name: 'The Answering Machine' })).toBeInTheDocument();
    expect(within(section).getByText('Hidden while it waits')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Leave it up' }));
    // (The test's plain query client re-mounts the page after a write, so look the section up again.)
    expect(await screen.findByText('No reported projects right now.', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(communityStore.notifications('m-rosa').some((n) => n.kind === 'report_outcome' && n.link === '/projects/pr4' && n.outcome === 'dismissed')).toBe(true);
    act(() => useSession.setState({ accountId: 'lab' }));
    await act(() => router.navigate('/projects/pr4'));
    expect(await screen.findByRole('heading', { name: 'The Answering Machine', level: 1 }, { timeout: 8000 })).toBeInTheDocument();
  }, 30000);
});
