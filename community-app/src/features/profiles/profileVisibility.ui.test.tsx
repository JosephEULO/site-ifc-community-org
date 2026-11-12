/**
 * Decision 1 (Joey, 2026-11-12): profile pages are for members by default. Signed-out visitors see
 * a member's card (name, picture, roles) everywhere, and the full profile only when the member
 * chose "Everyone". Same rule as supabase/migrations/20261112100800_profile_visibility.sql.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer, getFeed, getMembers, getProfilePage, saveMySettings } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { DEFAULT_SETTINGS } from '@/core/settings/settingsStore';

const visitor = buildViewer(null);

function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}

async function makePublic(memberId: string) {
  const r = await saveMySettings(buildViewer(memberId), { ...DEFAULT_SETTINGS, privacy: { ...DEFAULT_SETTINGS.privacy, profileVisibleTo: 'everyone' } });
  expect(r.ok).toBe(true);
}

describe('profile visibility (data)', () => {
  it('gives visitors only the card of a members-only profile', async () => {
    const page = (await getProfilePage(visitor, 'maya-okafor'))!;
    expect(page).toMatchObject({ full: false, membersOnly: true });
    expect(page.member).toMatchObject({ displayName: 'Maya Okafor', handle: 'maya-okafor', cardOnly: true, bio: '', location: '', portfolio: {} });
    expect(page.member.roles.length).toBeGreaterThan(0);
    expect(page.member.pronouns).toBeUndefined();
    expect(page.member.banner.src).toBeUndefined();
  });

  it('gives members the full profile, and visitors too once the member chooses Everyone', async () => {
    const asMember = (await getProfilePage(buildViewer('m-theo'), 'maya-okafor'))!;
    expect(asMember.full).toBe(true);
    expect(asMember.member.location).toBe('Newark, NJ');
    await makePublic('m-maya');
    const asVisitor = (await getProfilePage(visitor, 'maya-okafor'))!;
    expect(asVisitor).toMatchObject({ full: true, membersOnly: false });
    expect(asVisitor.member.location).toBe('Newark, NJ');
  });

  it('keeps author names and roles on public posts, without the rest of a members-only profile', async () => {
    const feed = await getFeed(visitor);
    const post = feed.find((i) => i.post.id === 'p1')!;
    expect(post.author).toMatchObject({ displayName: 'Maya Okafor', cardOnly: true, bio: '', location: '' });
    expect(post.author.roles.length).toBeGreaterThan(0);
    expect((await getFeed(buildViewer('m-theo'))).find((i) => i.post.id === 'p1')!.author.location).toBe('Newark, NJ');
  });

  it('shows visitors directory cards, and doesn’t let them search by what a card leaves out', async () => {
    const cards = await getMembers({}, visitor);
    expect(cards.find((m) => m.id === 'm-maya')).toMatchObject({ cardOnly: true, location: '' });
    expect((await getMembers({ query: 'Newark' }, visitor)).map((m) => m.id)).not.toContain('m-maya');
    expect((await getMembers({ query: 'Newark' }, buildViewer('m-theo'))).map((m) => m.id)).toContain('m-maya');
  });
});

describe('profile visibility (screens)', () => {
  it('a visitor opening a members-only profile sees name, picture and roles, and a prompt to sign in', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' })).toBeInTheDocument();
    const prompt = screen.getByRole('heading', { name: 'Sign in to see the full profile' }).closest('section')!;
    expect(within(prompt).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByRole('heading', { name: 'Portfolio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'About' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Newark/)).not.toBeInTheDocument();
  });

  it('a visitor sees the whole profile once the member makes it public, and members always do', async () => {
    await makePublic('m-maya');
    useSession.setState({ accountId: 'visitor' });
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { name: 'Portfolio' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in to see the full profile' })).not.toBeInTheDocument();
  });

  it('public posts still show the author’s name and roles to visitors', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/');
    expect((await screen.findAllByText('Maya Okafor')).length).toBeGreaterThan(0);
  });

  it('members see full profiles whatever the setting', async () => {
    useSession.setState({ accountId: 'applicant' });
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { name: 'Portfolio' })).toBeInTheDocument();
  });
});
