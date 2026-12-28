import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import type { Member } from '@/core/types';
import { filterDirectory, memberMatchesQuery } from './localMembers';
import { MemberCardSkeletons } from './MembersParts';

// Counts how often the page asks for the directory (Joey, 2026-11-28: "There is a noticeable delay when searching for
// members"). Tabs and search used to ask again each time and showed a blank box until the answer came.
const calls = vi.hoisted(() => ({ getMembers: 0 }));
vi.mock('@/core/api', async (orig) => {
  const real = await orig<typeof import('@/core/api')>();
  return { ...real, getMembers: (...a: Parameters<typeof real.getMembers>) => { calls.getMembers++; return real.getMembers(...a); } };
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const names = (region: HTMLElement) => within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent!.trim());

describe('Members tabs and search show at once', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
    calls.getMembers = 0;
  });

  it('loads the directory once, then switches tabs and searches without asking again', async () => {
    const user = userEvent.setup();
    renderAt('/members');
    const all = await screen.findByRole('region', { name: 'All members' }, W);
    await within(all).findAllByRole('heading', { level: 3 }, W);
    expect(calls.getMembers).toBe(1);

    const tabs = screen.getByRole('group', { name: 'Member groups' });
    await user.click(within(tabs).getByRole('button', { name: 'Below-the-Line' }));
    // The tab's cards are there straight away: no placeholder, no blank box.
    const below = screen.getByRole('region', { name: 'Below-the-Line' });
    expect(screen.queryByTestId('member-card-skeletons')).toBeNull();
    expect(names(below)).toContain('Luis Ferreira');
    await user.click(within(screen.getByRole('group', { name: 'Parts of Below-the-Line' })).getByRole('button', { name: 'Lighting & Grip' }));
    expect(names(screen.getByRole('region', { name: 'Below-the-Line' }))).toContain('Luis Ferreira');

    await user.click(within(tabs).getByRole('button', { name: 'All Members' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search members' }), 'luis');
    expect(names(screen.getByRole('region', { name: 'All members' }))).toEqual(['Luis Ferreira']);
    await user.clear(screen.getByRole('searchbox', { name: 'Search members' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search members' }), 'chief lighting');
    expect(names(screen.getByRole('region', { name: 'All members' }))).toContain('Luis Ferreira');

    expect(calls.getMembers).toBe(1);
  });
});

describe('the directory filters', () => {
  const m = (over: Partial<Member>): Member => ({
    id: 'x', handle: 'sam-lee', displayName: 'Sam Lee', location: 'Austin, TX', bio: '', avatar: {} as Member['avatar'], banner: {} as Member['banner'],
    roles: [{ roleId: 'gaffer', rank: 1 }], platformRole: 'member', openToCollaborate: false, joinedYear: 2026, portfolio: {}, fictional: false, ...over,
  });

  it('matches the name, handle, location, skills, role names, other names, category and the title shown', () => {
    const sam = m({ skills: ['Steadicam'], roles: [{ roleId: 'actor', rank: 1, displayLabel: 'Actress' }, { roleId: 'gaffer', rank: 2 }] });
    for (const q of ['sam', 'SAM-LEE', 'austin', 'steadi', 'gaffer', 'chief lighting', 'actress', 'actor', '  sam  ', '']) expect(memberMatchesQuery(sam, q)).toBe(true);
    expect(memberMatchesQuery(sam, 'editor')).toBe(false);
    // A hidden location reaches the page empty, so it isn't searched.
    expect(memberMatchesQuery(m({ location: '' }), 'austin')).toBe(false);
  });

  it('applies a people group, a role, a department and a skill', () => {
    const a = m({ id: 'a', roles: [{ roleId: 'gaffer', rank: 2 }, { roleId: 'actor', rank: 1 }], skills: ['Comedy'] });
    const b = m({ id: 'b', roles: [{ roleId: 'actor', rank: 1 }] });
    const ids = (list: Member[]) => list.map((x) => x.id);
    expect(ids(filterDirectory([a, b], { roleIds: ['gaffer'] }))).toEqual(['a']);
    expect(ids(filterDirectory([a, b], { roleId: 'actor' }))).toEqual(['a', 'b']);
    expect(ids(filterDirectory([a, b], { departmentId: 'lighting-grip' }))).toEqual(['a']);
    expect(ids(filterDirectory([a, b], { skill: 'comed' }))).toEqual(['a']);
    expect(ids(filterDirectory([a, b], {}))).toEqual(['a', 'b']);
  });
});

describe('loading placeholders', () => {
  it('shows placeholder cards, with rounded-square photos in the list, and tells screen readers it is loading', () => {
    const { rerender } = render(<MemberCardSkeletons layout="grid" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.getByTestId('member-card-skeletons').querySelectorAll('li')).toHaveLength(8);
    rerender(<MemberCardSkeletons layout="list" />);
    expect(screen.getByTestId('member-card-skeletons').querySelector('.rounded-\\[22\\%\\]')).not.toBeNull();
  });
});
