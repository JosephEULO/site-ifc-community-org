import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { useLayoutStore } from '@/core/layout';
import { MEMBER_SCORE_NAME, nextSteps, scoreFromCounts } from '@/core/memberScore';
import { scoreLevel } from './MemberScoreCard';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const title = `Your ${MEMBER_SCORE_NAME}`;
beforeEach(() => { adminStore.replaceModules({}); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

afterEach(() => vi.unstubAllGlobals());

describe('the private member score (Joey, Nov 17)', () => {
  it('weights contributing over volume: caps stop extra posts from adding more, and the parts add up to 100', () => {
    // Without the Engagement Tracker's Check-ins part (its switch starts off) the parts add up to 100 exactly.
    const s = scoreFromCounts({ photo: 1, bio: 1, posts: 40, answered: 1, comments: 3 }, new Set(['check_ins']));
    expect(s.parts.reduce((n, p) => n + p.max, 0)).toBe(100);
    expect(s.parts.find((p) => p.key === 'posts')).toMatchObject({ count: 40, points: 10, max: 10 });
    expect(s.score).toBe(3 + 3 + 10 + 3 + 3);
    // Tips point at the parts worth the most that still have room.
    expect(nextSteps(s).map((p) => p.key)).toEqual(['projects_started', 'projects_joined']);
  });

  it('leaves out parts whose feature is switched off and scales the rest to 100 (Code check M1)', () => {
    const s = scoreFromCounts({ photo: 1, bio: 1, posts: 40, answered: 1, comments: 3 }, new Set(['connections', 'projects_started', 'projects_joined', 'challenge_entries', 'challenge_votes', 'events', 'check_ins']));
    expect(s.parts.map((p) => p.key)).toEqual(['photo', 'bio', 'role', 'place', 'posts', 'answered', 'comments']);
    expect(s.score).toBe(Math.round((22 * 100) / 45));
    expect(nextSteps(s).map((p) => p.key)).not.toContain('events');
  });

  it('counts check-ins as their own part (Joey, Nov 30: "a new spark score category for check ins"), scaled with the rest', () => {
    const s = scoreFromCounts({ photo: 1, bio: 1, check_ins: 9 });
    expect(s.parts.find((p) => p.key === 'check_ins')).toEqual({ key: 'check_ins', count: 9, points: 15, max: 15 });
    expect(s.score).toBe(Math.round((21 * 100) / 115));
  });

  it('names a level for the score, about the member alone (Joey, Nov 28: more visual)', () => {
    expect([0, 24, 25, 49, 50, 74, 75, 99, 100].map(scoreLevel)).toEqual(['start', 'start', 'build', 'build', 'roll', 'roll', 'spotlight', 'spotlight', 'lit']);
  });

  it('is off until the Super Admin switches it on', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
  });

  it('shows on the member’s Home, marked private, with a breakdown and tips', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_score: true });
    renderAt('/', 'member');
    expect(await screen.findByRole('heading', { name: title }, W)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see this/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: new RegExp(`^${title}: \\d+ out of 100$`) })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How it adds up' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(`^To raise your ${MEMBER_SCORE_NAME}:`) })).toBeInTheDocument();
    expect(screen.getByText(/^Up to \d+ more points?\.$/)).toBeInTheDocument();
  });

  it('never shows on someone else’s profile, even to the Super Admin', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_score: true });
    renderAt('/members/maya-okafor', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
  });

  it.each(['studio', 'classic'] as const)('is not on the member’s own profile (%s layout; owner, Dec 23, 2026)', { timeout: 20000 }, async (choice) => {
    adminStore.replaceModules({ member_score: true });
    useLayoutStore.setState({ choice, openGroups: {} });
    renderAt('/members/maya-okafor', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument());
  });

  it('shows on Home in the Classic layout too', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_score: true });
    useLayoutStore.setState({ choice: 'classic', openGroups: {} });
    renderAt('/', 'member');
    expect((await screen.findAllByRole('heading', { name: title }, W)).length).toBeGreaterThan(0);
  });

  it('plays the film countdown once by itself, again from its button, and always names the score (owner, Dec 23, 2026)', { timeout: 30000 }, async () => {
    const cards: { cb: IntersectionObserverCallback; el?: Element }[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      own: { cb: IntersectionObserverCallback; el?: Element };
      constructor(cb: IntersectionObserverCallback) { this.own = { cb }; cards.push(this.own); }
      observe(el: Element) { this.own.el = el; }
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
    });
    adminStore.replaceModules({ member_score: true });
    renderAt('/', 'member');
    await screen.findByRole('heading', { name: title }, W);
    const card = () => document.querySelector('[data-leader]')!;
    const seen = () => cards.filter((c) => c.el === card());
    await waitFor(() => expect(seen()).toHaveLength(1));
    expect(card()).toHaveAttribute('data-leader', 'score');
    act(() => seen()[0]!.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(card()).toHaveAttribute('data-leader', 'counting');
    // The score is named for screen readers while the numbers run.
    expect(screen.getByRole('img', { name: new RegExp(`^${title}: \\d+ out of 100$`) })).toBeInTheDocument();
    await waitFor(() => expect(card()).toHaveAttribute('data-leader', 'score'), { timeout: 7000 });
    fireEvent.click(screen.getByRole('button', { name: 'Play the countdown' }));
    expect(card()).toHaveAttribute('data-leader', 'counting');
  });
});
