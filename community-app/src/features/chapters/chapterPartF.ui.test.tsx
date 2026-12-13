/**
 * Part F on a chapter's page, in the preview (each switch off to start): the production guide (a member suggests, the
 * Super Admin approves; the area only for members of the chapter), partner venues (kept by the Super Admin and the
 * Events Producer, read-only for members) and the monthly meetup rule. The data service's rules, the daily job and
 * chapter vs chapter are tested in cloudflare/data/test/chapter-part-f.test.mjs. Made-up chapter only (Testville).
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { getChapterGuide, getChapterMeetup, getChapterVenues, joinChapter, openDemoChapters, resetDemoPartF, setChapterAccess } from '@/core/chapters';
import { addTestville, TESTVILLE_SLUG } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
const maya = () => buildViewer('m-maya');
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
async function setUp(modules: Record<string, boolean>) {
  const c = await addTestville();
  adminStore.replaceModules({ chapters: true, ...modules });
  openDemoChapters();
  await setChapterAccess(admin(), c.id, 'm-maya', true);
  expect((await joinChapter(maya(), c.id)).ok).toBe(true);
  return c;
}

beforeEach(() => resetDemoPartF());
afterEach(() => cleanup());

describe('production guide', () => {
  it('isn’t there while its switch is off (it starts off)', { timeout: 20000 }, async () => {
    const c = await setUp({});
    expect(await getChapterGuide(maya(), c.id)).toBeNull();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await screen.findByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('region', { name: 'Production guide' })).not.toBeInTheDocument();
  });

  it('a member suggests; the Super Admin approves; the area shows only to members of the chapter', { timeout: 20000 }, async () => {
    const c = await setUp({ chapter_production_guide: true });
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Production guide' }, W);
    expect(panel).toHaveTextContent('Nothing in the guide yet.');
    await user.click(within(panel).getByRole('button', { name: 'Suggest an entry' }));
    const dialog = await screen.findByRole('dialog', undefined, W);
    await user.selectOptions(within(dialog).getByLabelText('Kind'), 'Gear rental');
    await user.type(within(dialog).getByLabelText('Name'), 'Testville Camera Rentals');
    await user.type(within(dialog).getByLabelText('Area (optional)', { exact: false }), 'Behind the old mill');
    await user.click(within(dialog).getByRole('button', { name: 'Send suggestion' }));
    expect(await within(panel).findByRole('list', { name: 'Your suggestions waiting' }, W)).toHaveTextContent('Testville Camera Rentals');
    expect(within(panel).queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'admin' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const queue = await screen.findByRole('list', { name: 'Waiting for a decision' }, W);
    expect(queue).toHaveTextContent('from Maya Okafor');
    await user.click(within(queue).getByRole('button', { name: 'Approve Testville Camera Rentals' }));
    await waitFor(async () => expect((await getChapterGuide(maya(), c.id))!.entries[0]).toMatchObject({ status: 'approved', area: 'Behind the old mill' }), W);
    expect((await getChapterGuide(buildViewer('m-sam'), c.id))!.entries[0]!.area).toBeNull();
    expect(adminStore.audit().at(-1)).toMatchObject({ actorId: 'm-joseph', summary: 'Approved Testville Camera Rentals for a chapter’s production guide' });
  });
});

describe('partner venues and the monthly meetup', () => {
  it('the Super Admin adds a venue; members see the card without the controls', { timeout: 20000 }, async () => {
    const c = await setUp({ chapter_venues: true });
    expect((await getChapterVenues(maya(), c.id))!.canEdit).toBe(false);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Partner venues' }, W);
    await user.click(within(panel).getByRole('button', { name: 'Add a venue' }));
    const dialog = await screen.findByRole('dialog', undefined, W);
    await user.type(within(dialog).getByLabelText('Name'), 'The Testville Mill');
    await user.type(within(dialog).getByLabelText('Address'), '1 Elm St, Testville');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(panel).findByText('1 Elm St, Testville', undefined, W)).toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'maya' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const seen = await screen.findByRole('region', { name: 'Partner venues' }, W);
    expect(seen).toHaveTextContent('The Testville Mill');
    expect(within(seen).queryByRole('button')).not.toBeInTheDocument();
  });

  it('the Super Admin sets the monthly meetup at a venue; the page says when and where', { timeout: 20000 }, async () => {
    const c = await setUp({ chapter_venues: true, chapter_meetup_rhythm: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const venues = await screen.findByRole('region', { name: 'Partner venues' }, W);
    await user.click(within(venues).getByRole('button', { name: 'Add a venue' }));
    let dialog = await screen.findByRole('dialog', undefined, W);
    await user.type(within(dialog).getByLabelText('Name'), 'The Testville Mill');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(venues).findByText('The Testville Mill', undefined, W);
    const panel = screen.getByRole('region', { name: 'Monthly meetup' });
    await user.click(within(panel).getByRole('button', { name: 'Set a monthly meetup' }));
    dialog = await screen.findByRole('dialog', undefined, W);
    await user.selectOptions(within(dialog).getByLabelText('Venue'), 'The Testville Mill');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(panel).toHaveTextContent('First Thursday of the month, 7:00 PM · The Testville Mill'), W);
    expect((await getChapterMeetup(maya(), c.id))!.canEdit).toBe(false);
  });
});
