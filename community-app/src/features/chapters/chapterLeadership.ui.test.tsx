/**
 * Chapter leadership in the app (switches chapter_roles and chapter_leadership_calls, both off to start): the panel on a
 * chapter's page, applying with the Chapter Leadership Agreement, the Super Admin's queue in Admin > Chapters (ONLY the
 * Super Admin approves), the leadership call, renamed titles, and the one-click step down. The data service's rules are
 * tested in cloudflare/data/test/chapter-roles.test.mjs. Made-up chapter only (Testville).
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import {
  DEFAULT_LEADERSHIP_SETTINGS, addCoordinator, decideLeadershipApplication, getChapterLeadership, joinChapter, listLeadershipApplications,
  openDemoChapters, saveLeadershipSettings, setChapterAccess,
} from '@/core/chapters';
import { addTestville, TESTVILLE_SLUG } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
const maya = () => buildViewer('m-maya');
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
/** Testville open, Maya a member of it (invited, then joined). */
async function setUp(extra: Record<string, boolean> = {}) {
  const c = await addTestville();
  adminStore.replaceModules({ chapters: true, chapter_roles: true, ...extra });
  openDemoChapters();
  await setChapterAccess(admin(), c.id, 'm-maya', true);
  expect((await joinChapter(maya(), c.id)).ok).toBe(true);
  return c;
}
const apply = async (user: ReturnType<typeof userEvent.setup>, panel: HTMLElement, title: string, agree = true) => {
  await user.click(within(panel).getByRole('button', { name: `Apply to be ${title}` }));
  const dialog = await screen.findByRole('dialog', undefined, W);
  await user.type(within(dialog).getByLabelText('Why you', { exact: false }), 'I already run monthly meetups here.');
  await user.type(within(dialog).getByLabelText('When you’re available', { exact: false }), 'Weeknights');
  if (agree) await user.click(within(dialog).getByRole('checkbox', { name: 'I’ve read and accept the Chapter Leadership Agreement' }));
  await user.click(within(dialog).getByRole('button', { name: 'Send application' }));
  return dialog;
};

afterEach(() => cleanup());

describe('chapter leadership: the panel', () => {
  it('isn’t there while the switch is off (it starts off)', { timeout: 20000 }, async () => {
    const c = await setUp({ chapter_roles: false });
    expect(await getChapterLeadership(maya(), c.id)).toBeNull();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await screen.findByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('region', { name: 'Chapter leadership' })).not.toBeInTheDocument();
  });

  it('shows the four roles; a member applies with the agreement, then waits for the Super Admin', { timeout: 20000 }, async () => {
    await setUp();
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Chapter leadership' }, W);
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Chapter Producer', 'Events Producer', 'Outreach Producer', 'Challenge Producer']);
    const dialog = await apply(user, panel, 'Events Producer', false);
    expect(await within(dialog).findByText('Read and accept the Chapter Leadership Agreement.', undefined, W)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'I’ve read and accept the Chapter Leadership Agreement' }));
    await user.click(within(dialog).getByRole('button', { name: 'Send application' }));
    expect(await within(panel).findByText('Sent. The Super Admin will answer.', undefined, W)).toBeInTheDocument();
    expect(await within(panel).findByText('Your application is with the Super Admin.', undefined, W)).toBeInTheDocument();
  });

  it('only the Super Admin approves; a coordinator can’t', { timeout: 20000 }, async () => {
    const c = await setUp();
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await apply(user, await screen.findByRole('region', { name: 'Chapter leadership' }, W), 'Chapter Producer');
    await waitFor(async () => expect((await listLeadershipApplications(admin())).length).toBe(1), W);
    const [app] = await listLeadershipApplications(admin());
    await addCoordinator(admin(), c.id, 'm-dev');
    expect(await decideLeadershipApplication(buildViewer('m-dev'), app!.id, true)).toEqual({ ok: false, errors: ['Only the Super Admin can do that.'] });
    expect(await listLeadershipApplications(buildViewer('m-dev'))).toEqual([]);
    cleanup();
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=chapters');
    const queue = await screen.findByRole('list', { name: 'Applications' }, W);
    await user.click(within(queue).getByRole('button', { name: `Approve Maya Okafor as Chapter Producer of ${c.name}` }));
    await waitFor(async () => expect((await getChapterLeadership(maya(), c.id))!.roles[0]!.holders.map((h) => h.profileId)).toContain('m-maya'), W);
    expect(adminStore.audit().at(-1)).toMatchObject({ actorId: 'm-joseph', summary: `Approved Maya Okafor as Chapter Producer of the ${c.name} chapter` });
  });

  it('keeps the approve and decline controls from everyone but the Super Admin', { timeout: 20000 }, async () => {
    await setUp();
    renderAt('/admin?tab=chapters');
    expect(await screen.findByText('Admins only', undefined, W)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Applications' })).not.toBeInTheDocument();
  });

  it('shows the leadership call when the threshold is reached and nobody holds the role', { timeout: 20000 }, async () => {
    await setUp({ chapter_leadership_calls: true });
    await saveLeadershipSettings(admin(), { ...DEFAULT_LEADERSHIP_SETTINGS, callProducerAt: 1 });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Chapter leadership' }, W);
    const call = within(panel).getByRole('note');
    expect(call).toHaveTextContent('Testville Test Chapter · Chapter leadership');
    expect(call).toHaveTextContent('This chapter is looking for a Chapter Producer — step in?');
    expect(within(call).getByRole('button', { name: 'Step in' })).toBeInTheDocument();
  });

  it('shows a renamed title as written, and steps down in one click', { timeout: 20000 }, async () => {
    const c = await setUp();
    await saveLeadershipSettings(admin(), { ...DEFAULT_LEADERSHIP_SETTINGS, titles: { ...DEFAULT_LEADERSHIP_SETTINGS.titles, events: 'Meetup Producer' } });
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Chapter leadership' }, W);
    expect(within(panel).getByRole('heading', { name: 'Meetup Producer' })).toBeInTheDocument();
    await apply(user, panel, 'Meetup Producer');
    await waitFor(async () => expect((await listLeadershipApplications(admin())).length).toBe(1), W);
    await decideLeadershipApplication(admin(), (await listLeadershipApplications(admin()))[0]!.id, true);
    cleanup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await user.click(await screen.findByRole('button', { name: 'Step down as Meetup Producer' }, W));
    await waitFor(async () => expect((await getChapterLeadership(maya(), c.id))!.roles[1]!.holders).toEqual([]), W);
  });
});
