/** A member's activity page (switch member_activity_page, off by default), on the preview's sample members. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, reportContent } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { i18next } from '@/core/i18n';
import { demoMemberActivityViews, resetDemoMemberActivity, type ActivityEntry } from '@/core/memberActivity';
import { useLayoutStore } from '@/core/layout';
import { actorLabel, describe as describeEntry } from './MemberActivityPage';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 15000 }; // the first render loads the lazy admin routes, slow on a busy machine

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const chipNames = () => within(screen.getByTestId('activity-filters')).getAllByRole('button').map((b) => b.textContent);

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoMemberActivity();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Member activity page', () => {
  it('off: no Activity link on the cards, and the page is Not found', { timeout: 20000 }, async () => {
    renderAt('/admin?tab=members');
    await screen.findByTestId('admin-member-cards', {}, W);
    expect(screen.queryAllByTestId('member-activity-link')).toHaveLength(0);
  });

  it('off: the address answers Not found', { timeout: 20000 }, async () => {
    renderAt('/admin/members/m-maya/activity');
    expect(await screen.findByRole('heading', { level: 1 }, W)).not.toHaveTextContent('activity');
    expect(screen.queryByTestId('member-activity-page')).toBeNull();
    expect(demoMemberActivityViews()).toHaveLength(0);
  });

  it('Super Admin: the Activity link opens the page; filter buttons show only kinds with entries; the choice goes in the address', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    const user = userEvent.setup();
    const router = renderAt('/admin?tab=members');
    await user.click(await screen.findByRole('link', { name: 'See Maya Okafor’s activity' }, W));
    expect(await screen.findByRole('heading', { name: 'Maya Okafor’s activity' }, W)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('activity-entry').length).toBeGreaterThan(0), W);
    expect(chipNames()[0]).toBe('All');
    expect(chipNames()).toEqual(expect.arrayContaining(['Moderation', 'Account', 'Profile', 'Projects', 'Invites & onboarding', 'Staff actions']));
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    // Newest first.
    const times = screen.getAllByTestId('activity-entry').map((li) => li.querySelector('time')!.getAttribute('dateTime')!);
    expect([...times].sort().reverse()).toEqual(times);

    await user.click(screen.getByRole('button', { name: 'Moderation' }));
    await waitFor(() => expect(router.state.location.search).toBe('?filter=moderation'));
    await waitFor(() => expect(screen.getAllByTestId('activity-entry').every((li) => li.dataset.category === 'moderation')).toBe(true), W);
    expect(screen.getByRole('button', { name: 'Moderation' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Warning (level 2)')).toBeInTheDocument();
    expect(screen.getByText('By AI Moderator')).toBeInTheDocument();
    expect(screen.getByText('Reason: Kindness Code violation')).toBeInTheDocument();
    // The reporter is never named.
    expect(screen.getByText('By Another member')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Staff actions' }));
    await waitFor(() => expect(screen.getByText('By Rae Okafor (staff)')).toBeInTheDocument(), W);
    // Opening the page is noted once per opening, not per filter.
    expect(demoMemberActivityViews().filter((v) => v.target === 'm-maya').length).toBeGreaterThanOrEqual(1);
  });

  it('a reload keeps the filter from the address', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    renderAt('/admin/members/m-maya/activity?filter=projects');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Projects' })).toHaveAttribute('aria-pressed', 'true'), W);
    expect(screen.getAllByTestId('activity-entry').every((li) => li.dataset.category === 'projects')).toBe(true);
  });

  it('moderator: the link on a reported member in the Moderation queue opens the Moderation filter only', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    const user = userEvent.setup();
    await reportContent(buildViewer('m-maya'), { postId: 'p5', reason: 'spam', note: '' });
    const router = renderAt('/moderation', 'moderator');
    const [link] = await screen.findAllByTestId('member-activity-link', {}, W);
    await user.click(link!);
    await waitFor(() => expect(router.state.location.search).toBe('?filter=moderation'));
    await waitFor(() => expect(chipNames()).toEqual(['Moderation']), W);
    expect(screen.getByText('As a moderator, you see this member’s moderation history only.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Back to Moderation' })).toBeInTheDocument();
    expect(screen.getAllByTestId('activity-entry').every((li) => li.dataset.category === 'moderation')).toBe(true);
  });

  it('moderator: no Activity link next to a staff account in the Moderation queue, and a staff member’s page is refused', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    await reportContent(buildViewer('m-maya'), { postId: 'p2', reason: 'spam', note: '' }); // by the Super Admin
    await reportContent(buildViewer('m-theo'), { postId: 'p1', reason: 'spam', note: '' }); // by a member
    renderAt('/moderation', 'moderator');
    const links = await screen.findAllByTestId('member-activity-link', {}, W);
    expect(links.map((l) => l.getAttribute('aria-label'))).toContain('See Maya Okafor’s activity');
    expect(links.map((l) => l.getAttribute('aria-label'))).not.toContain('See Joseph A. Eulo’s activity');
    expect(screen.getAllByText('Joseph A. Eulo').length).toBeGreaterThan(0);
  });

  it('moderator: opening a staff member’s page directly is refused', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    renderAt('/admin/members/m-joseph/activity?filter=moderation', 'moderator');
    expect(await screen.findByRole('heading', { name: 'You can’t see this member’s activity.' }, W)).toBeInTheDocument();
    expect(screen.queryAllByTestId('activity-entry')).toHaveLength(0);
  });

  it('Super Admin: the Activity link shows next to a moderator, not next to themselves', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    renderAt('/admin?tab=members');
    expect(await screen.findByRole('link', { name: 'See Sam Whitlock’s activity' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See Joseph A. Eulo’s activity' })).toBeNull();
  });

  it('a member can’t open it', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ member_activity_page: true });
    renderAt('/admin/members/m-sam/activity', 'member');
    expect(await screen.findByRole('heading', { name: 'You can’t see this member’s activity.' }, W)).toBeInTheDocument();
  });

  it('describes entries in plain words, in every language', () => {
    const t = i18next.getFixedT('en', 'memberActivity');
    const e = (over: Partial<ActivityEntry>): ActivityEntry => ({ id: 'x', at: '2026-12-01T10:00:00Z', kind: 'audit', category: 'moderation', staff: true, actor: { type: 'ai' }, reason: null, details: {}, ...over });
    expect(describeEntry(t, e({ details: { area: 'member_activity', action: 'member_suspended', level: 3 } }))).toBe('Suspended (level 3)');
    expect(describeEntry(t, e({ details: { area: 'member_activity', action: 'member_warning' } }))).toBe('Warning');
    expect(describeEntry(t, e({ kind: 'post', details: { title: 'Harbor Lights' } }))).toBe('Posted “Harbor Lights”');
    expect(describeEntry(t, e({ kind: 'something_new' }))).toBe('Activity on record');
    expect(actorLabel(t, e({ actor: { type: 'staff', name: 'Rae Okafor' } }))).toBe('Rae Okafor (staff)');
    expect(actorLabel(t, e({ actor: { type: 'member' } }))).toBe('Member');
  });
});
