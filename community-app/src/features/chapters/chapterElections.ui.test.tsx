/**
 * Chapter elections in the app (switch chapter_elections, off to start): the ballot and the member's offer on a chapter's
 * page, the candidates' agreement point, and the Super Admin's eligibility, openings and confirm in Admin > Chapters.
 * The preview doesn't run elections (the data service's daily job does), so the election calls are stubbed here with
 * made-up data; the data service's rules (secret ballot, cutoffs, tie, low turnout, 403s) are tested in
 * cloudflare/data/test/chapter-elections.test.mjs. Made-up chapter and people only (Testville).
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { joinChapter, openDemoChapters, setChapterAccess, type ChapterElection, type ElectionOpening, type LeadershipApplication } from '@/core/chapters';
import * as preview from '@/core/chapters/mockChapters';
import { addTestville, TESTVILLE_NAME, TESTVILLE_SLUG } from '@/test/chapterFixtures';

const stub = vi.hoisted(() => ({
  elections: [] as unknown[], openings: [] as unknown[], applications: [] as unknown[],
  vote: vi.fn(async () => ({ ok: true as const, value: true as const })),
  answer: vi.fn(async () => ({ ok: true as const, value: true as const })),
  eligible: vi.fn(async () => ({ ok: true as const, value: true as const })),
  confirm: vi.fn(async () => ({ ok: true as const, value: true as const })),
}));
vi.mock('@/core/chapters', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/chapters')>();
  return {
    ...real,
    getChapterLeadership: async (...a: Parameters<typeof real.getChapterLeadership>) => {
      const r = await real.getChapterLeadership(...a);
      return r && { ...r, elections: true };
    },
    getChapterElections: async () => stub.elections,
    voteInElection: stub.vote,
    answerLeadershipOffer: stub.answer,
    listLeadershipApplications: async (v: Parameters<typeof real.listLeadershipApplications>[0]) => (real.isSuperAdminViewer(v) ? stub.applications : []),
    markLeadershipEligible: stub.eligible,
    listElectionOpenings: async (v: Parameters<typeof real.listElectionOpenings>[0]) => (real.isSuperAdminViewer(v) ? stub.openings : []),
    confirmElection: stub.confirm,
  };
});

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
const maya = () => buildViewer('m-maya');
const CLOSES = '2027-01-08T09:00:00.000Z';
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
async function setUp() {
  const c = await addTestville();
  adminStore.replaceModules({ chapters: true, chapter_roles: true, chapter_elections: true });
  openDemoChapters();
  await setChapterAccess(admin(), c.id, 'm-maya', true);
  expect((await joinChapter(maya(), c.id)).ok).toBe(true);
  return c;
}
const voting = (over: Partial<ChapterElection> = {}): ChapterElection => ({
  id: 'op-vote', role: 'chapter', title: 'Chapter Producer', state: 'voting', applicationsCloseAt: '2027-01-01T09:00:00.000Z', votingClosesAt: CLOSES,
  ballot: [
    { applicationId: 'app-ana', name: 'Ana Testperson', craft: 'Director', why: 'I host the Testville monthly screenings.' },
    { applicationId: 'app-ben', name: 'Ben Testperson', craft: null, why: 'I can book venues across Test State.' },
  ],
  canVote: true, hasVoted: false, myOffer: null, ...over,
});

beforeEach(() => {
  stub.elections = []; stub.openings = []; stub.applications = [];
  for (const f of [stub.vote, stub.answer, stub.eligible, stub.confirm]) f.mockClear();
});
afterEach(() => cleanup());

describe('chapter elections: the chapter page', () => {
  it('shows the ballot (name, craft, why you), no counts, and casts one vote', { timeout: 20000 }, async () => {
    const c = await setUp();
    stub.elections = [voting()];
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const box = await screen.findByRole('region', { name: 'Elections' }, W);
    expect(box).toHaveTextContent('Your vote is secret.');
    expect(box).toHaveTextContent('Ana Testperson · Director');
    expect(box).toHaveTextContent('I can book venues across Test State.');
    expect(box.textContent).not.toMatch(/votes?:/i);
    await user.click(within(box).getByRole('button', { name: 'Cast my vote' }));
    expect(await within(box).findByText('Pick someone on the ballot.', undefined, W)).toBeInTheDocument();
    expect(stub.vote).not.toHaveBeenCalled();
    await user.click(within(box).getByRole('radio', { name: /Ben Testperson/ }));
    await user.click(within(box).getByRole('button', { name: 'Cast my vote' }));
    await waitFor(() => expect(stub.vote).toHaveBeenCalledWith(expect.objectContaining({ member: expect.objectContaining({ id: 'm-maya' }) }), c.id, 'op-vote', 'app-ben'), W);
  });

  it('after voting, or when not allowed to vote, there is no choice to make', { timeout: 20000 }, async () => {
    await setUp();
    stub.elections = [voting({ canVote: false, hasVoted: true }), voting({ id: 'op-2', role: 'events', title: 'Events Producer', canVote: false })];
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const box = await screen.findByRole('region', { name: 'Elections' }, W);
    expect(within(box).queryAllByRole('radio')).toEqual([]);
    expect(within(box).queryByRole('button', { name: 'Cast my vote' })).not.toBeInTheDocument();
    expect(box).toHaveTextContent('You’ve voted. Thank you.');
    expect(box).toHaveTextContent('Voting is for active members of this chapter whose accounts are old enough.');
  });

  it('answers an offer to co-produce', { timeout: 20000 }, async () => {
    const c = await setUp();
    stub.elections = [voting({ id: 'op-offer', role: 'events', title: 'Events Producer', state: 'offer', ballot: [], canVote: false, myOffer: 'pre' })];
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const offer = within(await screen.findByRole('region', { name: 'Elections' }, W)).getByRole('note');
    expect(offer).toHaveTextContent('You and one other candidate are eligible for Events Producer. Co-produce together?');
    await user.click(within(offer).getByRole('button', { name: 'No, thanks' }));
    await waitFor(() => expect(stub.answer).toHaveBeenCalledWith(expect.anything(), c.id, 'op-offer', false), W);
  });

  it('adds the candidates’ point to the agreement while elections are on', { timeout: 20000 }, async () => {
    await setUp();
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const panel = await screen.findByRole('region', { name: 'Chapter leadership' }, W);
    await user.click(within(panel).getByRole('button', { name: 'Apply to be Events Producer' }));
    const dialog = await screen.findByRole('dialog', undefined, W);
    expect(dialog).toHaveTextContent('As a candidate: no buying votes, no gifts, no pressure.');
  });
});

const application = (over: Partial<LeadershipApplication> = {}): LeadershipApplication => ({
  id: 'app-ana', chapterId: 'c', chapterName: TESTVILLE_NAME, chapterSlug: TESTVILLE_SLUG, role: 'chapter', title: 'Chapter Producer', profileId: 'p-ana',
  name: 'Ana Testperson', handle: null, why: 'I host the Testville monthly screenings.', availability: 'Weeknights', status: 'pending',
  createdAt: '2026-12-13T09:00:00.000Z', openingId: 'op-1', eligible: false, ...over,
});
const opening = (over: Partial<ElectionOpening> = {}): ElectionOpening => ({
  id: 'op-1', chapterId: 'c', chapterName: TESTVILLE_NAME, chapterSlug: TESTVILLE_SLUG, role: 'chapter', title: 'Chapter Producer', state: 'voting',
  outcome: null, applicationsCloseAt: '2027-01-01T09:00:00.000Z', votingClosesAt: CLOSES, winnerApplication: null, votesCast: 4,
  candidates: [
    { applicationId: 'app-ana', name: 'Ana Testperson', status: 'pending', eligible: true, votes: null },
    { applicationId: 'app-ben', name: 'Ben Testperson', status: 'pending', eligible: true, votes: null },
    { applicationId: 'app-cy', name: 'Cy Testperson', status: 'pending', eligible: true, votes: null },
  ], ...over,
});

describe('chapter elections: Admin > Chapters (the Super Admin only)', () => {
  it('marks an applicant eligible instead of approving them', { timeout: 20000 }, async () => {
    await setUp();
    stub.applications = [application()];
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const queue = await screen.findByRole('list', { name: 'Applications' }, W);
    expect(within(queue).queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument();
    await user.click(within(queue).getByRole('button', { name: `Make Ana Testperson eligible for Chapter Producer of ${TESTVILLE_NAME}` }));
    await waitFor(() => expect(stub.eligible).toHaveBeenCalledWith(expect.objectContaining({ member: expect.objectContaining({ id: 'm-joseph' }) }), 'app-ana', true), W);
  });

  it('while voting shows only how many have voted; once closed, the counts and Confirm', { timeout: 20000 }, async () => {
    await setUp();
    stub.openings = [opening()];
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=chapters');
    let list = await screen.findByRole('list', { name: 'Elections' }, W);
    expect(list).toHaveTextContent('Votes so far: 4');
    expect(list.textContent).not.toMatch(/Votes: /);
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
    cleanup();
    stub.openings = [opening({ state: 'confirm', votesCast: null, winnerApplication: 'app-ben',
      candidates: opening().candidates.map((c, i) => ({ ...c, votes: [1, 3, 0][i]! })) })];
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    list = await screen.findByRole('list', { name: 'Elections' }, W);
    expect(list).toHaveTextContent('Ben TestpersonVotes: 3');
    await user.click(within(list).getByRole('button', { name: `Confirm Ben Testperson as Chapter Producer of ${TESTVILLE_NAME}` }));
    await waitFor(() => expect(stub.confirm).toHaveBeenCalledWith(expect.anything(), 'op-1', 'app-ben'), W);
  });

  it('keeps eligibility, openings and confirm from everyone but the Super Admin', { timeout: 20000 }, async () => {
    const c = await setUp();
    stub.applications = [application()];
    stub.openings = [opening({ state: 'deciding' })];
    renderAt('/admin?tab=chapters');
    expect(await screen.findByText('Admins only', undefined, W)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Applications' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Elections' })).not.toBeInTheDocument();
    // The preview's own calls refuse a coordinator, as the data service answers 403.
    await preview.addCoordinator(admin(), c.id, 'm-dev');
    const dev = buildViewer('m-dev');
    expect(await preview.markLeadershipEligible(dev, 'app-ana', true)).toEqual({ ok: false, errors: ['Only the Super Admin can do that.'] });
    expect(await preview.confirmElection(dev, 'op-1', 'app-ana')).toEqual({ ok: false, errors: ['Only the Super Admin can do that.'] });
  });
});
