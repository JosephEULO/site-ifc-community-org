import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { addComment, buildViewer, createDemoAccount, createPost, getAuditLog, getEvents, getFeed, getMembers, submitApplication, getDecisionLog, DEMO_AUTH_MESSAGE } from '@/core/api/mockApi';
import { eventStore } from '@/core/api/eventStore';
import { postStore } from '@/core/api/postStore';
import { useSession } from '@/core/auth/session';
import { settingsFor, useSettingsStore } from '@/core/settings/settingsStore';
import type { LabAnswers } from '@/core/types';

const goodLabAnswers: LabAnswers = {
  background: 'I have directed three short films with friends and edited a local band video last spring.',
  goals: 'Finish a five minute short for a Lab challenge and learn to light a night exterior on a budget.',
  workLink: '', feedback: 'I like notes that are specific and kind, and I try to give them the same way in return.',
  interests: ['Workshops'], agreement: true,
};

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

afterEach(() => vi.restoreAllMocks());

async function joined() {
  const r = await createDemoAccount({ firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', password: 'lights-camera-2026' });
  if (!r.ok) throw new Error(r.errors.join(' '));
  useSession.getState().signInAsJoined(r.value.id);
  return r.value;
}

describe('download my data', () => {
  it('saves everything held about you as one JSON file', async () => {
    useSession.setState({ accountId: 'member' });
    const clicks: { download: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push({ download: this.download, href: this.href }); });
    const blobs: Blob[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blobs.push(b as Blob); return 'blob:test/export'; });
    const user = userEvent.setup();
    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Download my data' }));
    expect(await screen.findByText(/Your data is downloading as indie-film-collective-maya-okafor-\d{4}-\d{2}-\d{2}\.json\./)).toBeInTheDocument();
    expect(create).toHaveBeenCalledOnce();
    expect(clicks[0]!.download).toMatch(/^indie-film-collective-maya-okafor-.*\.json$/);
    const data = JSON.parse(await blobs[0]!.text());
    expect(data).toMatchObject({ format: 'Indie Film Collective data export, version 1', profile: { id: 'm-maya', handle: 'maya-okafor' } });
    expect(data.posts.map((p: { id: string }) => p.id)).toContain('p1');
    expect(data.comments.map((c: { id: string }) => c.id)).toContain('c2');
    expect(data.settings.privacy.profileVisibleTo).toBe('members');
  });
});

describe('delete my account', () => {
  it('says plainly what goes and what stays, and needs the handle typed', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete your account?' });
    expect(within(dialog).getByText('Your posts, with all the comments and replies under them')).toBeInTheDocument();
    expect(within(dialog).getByText('Events and projects you created stay up as community listings')).toBeInTheDocument();
    expect(within(dialog).getByText(/showing you as “Deleted member”/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Delete my account' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type your handle/), 'maya');
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type your handle/), '-okafor');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    // The preview's built-in demo people can't be deleted.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Demo accounts can’t be deleted in this preview');
    expect(buildViewer('m-maya').member).not.toBeNull();
  });

  it('is not offered to the Super Admin, with the reason', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/settings');
    const button = await screen.findByRole('button', { name: 'Delete my account' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/only account that can approve Indie Film Lab applications/);
  });

  it('removes a joined member’s posts with the replies under them, their comments elsewhere and their profile; their events stay', async () => {
    const ana = await joined();
    const anaViewer = buildViewer(ana.id);
    const posted = await createPost(anaViewer, { body: 'My first post.', audience: 'members' });
    if (!posted.ok) throw new Error(posted.errors.join(' '));
    await addComment(buildViewer('m-maya'), posted.value.id, 'Welcome, Ana!');
    await addComment(anaViewer, 'p1', 'Lovely light.');
    await submitApplication(anaViewer, goodLabAnswers);
    eventStore.upsert({ id: 'e-ana', title: 'Ana’s table read', kind: 'Meetup', startsAt: '2026-12-20T19:00:00.000Z', location: 'Newark, NJ', summary: 'Read-through.', createdBy: ana.id });
    useSettingsStore.getState().update(ana.id, (s) => ({ ...s, theme: 'light' }));

    const user = userEvent.setup();
    const router = renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText(/Type your handle/), `@${ana.handle}`);
    await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account is deleted' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings');

    // Signed out, and the profile is gone from the community.
    expect(useSession.getState()).toMatchObject({ accountId: 'visitor', joinedMemberId: null });
    expect(buildViewer(ana.id).member).toBeNull();
    expect((await getMembers({ query: 'Ana' })).map((m) => m.id)).not.toContain(ana.id);
    // Their post and Maya's reply under it, and their comment on Maya's post.
    expect(postStore.byId(posted.value.id)).toBeUndefined();
    const feed = await getFeed(buildViewer('m-maya'));
    expect(feed.flatMap((i) => i.post.comments).some((c) => c.authorId === ana.id || c.body === 'Welcome, Ana!')).toBe(false);
    expect(postStore.byId('p1')!.comments.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(settingsFor(useSettingsStore.getState().byMember, ana.id).theme).toBe('dark');
    // The event stays as a community listing; Lab history shows "Deleted member".
    expect((await getEvents()).map((e) => e.id)).toContain('e-ana');
    const log = (await getDecisionLog(buildViewer('m-joseph')))!;
    expect(log.find((e) => e.applicant.id === ana.id)?.applicant.displayName).toBe('Deleted member');
    expect((await getAuditLog(buildViewer('m-joseph')))!.some((r) => r.detail?.startsWith('Applicant: Deleted member.'))).toBe(true);
  });

  it('is refused unless the handle matches, whatever the screen sends', async () => {
    const { deleteMyAccount } = await import('@/core/api/mockApi');
    const ana = await joined();
    expect(await deleteMyAccount(buildViewer(ana.id), 'someone-else')).toEqual({ ok: false, errors: ['Type your handle to confirm.'] });
    expect(await deleteMyAccount(buildViewer('m-joseph'), 'joseph')).toEqual({ ok: false, errors: ['The super-admin account can’t be deleted here.'] });
    expect(buildViewer(ana.id).member).not.toBeNull();
  });
});

describe('email, password and sign-in methods in the preview', () => {
  it('check their input, then explain the demo accounts', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/settings');
    await user.type(await screen.findByLabelText('New email'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Change email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
    await user.clear(screen.getByLabelText('New email'));
    await user.type(screen.getByLabelText('New email'), 'maya@example.com');
    await user.click(screen.getByRole('button', { name: 'Change email' }));
    expect(await screen.findByText(DEMO_AUTH_MESSAGE)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Connect Google' }));
    await waitFor(() => expect(screen.getAllByText(DEMO_AUTH_MESSAGE).length).toBeGreaterThan(1));
    expect(screen.getByText('Sign in with Facebook').parentElement).toHaveTextContent('Coming soon.');
  });
});
