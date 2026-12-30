/** Pilot Builder points (switch beta_builder_scorecard) in the preview: the member's scorecard, Top Builders, and the Super Admin's panel. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { adjustPoints, builderParticipated, decideReward, reverseReward, setRewardPath, demoBuilderAudit, PARTICIPATION, demoBuilderNotes, getBuilderBoard, getMyScorecard, getTopBuilders, levelFor, resetDemoBuilder } from '@/core/builder';
import { fileBugV2, fileIdea, listIdeas, listTeamBugs, resetDemoFeedback, setIdeaStatus, triageBug, voteIdea } from '@/core/feedback';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const MAYA = 'm-maya';
const JOSEPH = 'm-joseph';
const maya = () => buildViewer(MAYA);
const joseph = () => buildViewer(JOSEPH);

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const ALL = { report_bug: true, bug_report_v2: true, feature_suggestions: true, beta_builder_scorecard: true };
async function confirmedBug(extra: { severity?: 'minor' | 'blocks_me'; helpful?: boolean } = {}) {
  await fileBugV2(maya(), { category: 'broken', severity: extra.severity ?? 'blocks_me', whatHappened: 'Save does nothing', whereSeen: '', device: '', steps: '', attachments: [] });
  const b = (await listTeamBugs(joseph()))![0]!;
  await triageBug(joseph(), b.id, 'confirmed', null, extra.helpful ?? true);
  return b.id;
}

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoFeedback();
  resetDemoBuilder();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('the rules', () => {
  it('levels at 25, 100 and 250', () => {
    expect([0, 24, 25, 99, 100, 249, 250].map(levelFor)).toEqual([null, null, 'beta_tester', 'beta_tester', 'beta_builder', 'beta_builder', 'founding_builder']);
  });

  it('off: reviewing feedback records nothing', async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true });
    await confirmedBug();
    adminStore.replaceModules(ALL);
    expect((await getMyScorecard(maya()))!.points).toBe(0);
  });

  it('on: points only after review; duplicates and spam earn nothing; a changed review takes them back', async () => {
    adminStore.replaceModules(ALL);
    await fileBugV2(maya(), { category: 'broken', severity: 'blocks_me', whatHappened: 'x', whereSeen: '', device: '', steps: '', attachments: [] });
    expect((await getMyScorecard(maya()))!.points).toBe(0);
    const id = (await listTeamBugs(joseph()))![0]!.id;
    await triageBug(joseph(), id, 'confirmed', null, true);
    expect((await getMyScorecard(maya()))!.points).toBe(33);
    await triageBug(joseph(), id, 'spam');
    expect((await getMyScorecard(maya()))!.points).toBe(0);
    expect(demoBuilderNotes().some((n) => n.profileId === MAYA && n.kind === 'builder_level' && n.detail === 'beta_tester')).toBe(true);
  });

  it('ideas: upvotes count once reviewed; planned and done earn more; never your own vote', async () => {
    adminStore.replaceModules(ALL);
    await fileIdea(joseph(), { area: 'feed', title: 'Pins', body: 'Pin a post.', attachments: [] });
    const idea = (await listIdeas(maya()))[0]!;
    await voteIdea(maya(), idea.id, true);
    expect((await voteIdea(joseph(), idea.id, true)).ok).toBe(false);
    await setIdeaStatus(joseph(), idea.id, 'planned');
    await setIdeaStatus(joseph(), idea.id, 'done');
    // Joseph is the author: 1 upvote from Maya + 10 + 20.
    expect((await getTopBuilders(maya())).find((t) => t.profileId === JOSEPH)?.points).toBe(31);
  });
});

describe('the scorecard in Settings', () => {
  it('off: no Pilot Builder section', { timeout: 20000 }, async () => {
    renderAt('/settings', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pilot Builder points' })).not.toBeInTheDocument();
  });

  it('on: points, level, progress and counts; leaving Top Builders hides the member there', { timeout: 25000 }, async () => {
    adminStore.replaceModules(ALL);
    await confirmedBug();
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const heading = await screen.findByRole('heading', { name: 'Pilot Builder points' }, W);
    const card = heading.closest('section')!;
    expect(await within(card).findByText('33 points', undefined, W)).toBeInTheDocument();
    expect(within(card).getByText('Pilot Tester')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar', { name: 'Progress to Pilot Builder' })).toHaveAttribute('aria-valuenow', '11');
    expect(within(card).getByText('67 points to Pilot Builder')).toBeInTheDocument();
    expect(within(card).getByText('Pilot Tester badge')).toBeInTheDocument();
    expect((await getTopBuilders(maya())).some((t) => t.profileId === MAYA)).toBe(true);
    await user.click(within(card).getByRole('switch', { name: 'Show me on Top Builders' }));
    await waitFor(async () => expect((await getTopBuilders(maya())).some((t) => t.profileId === MAYA)).toBe(false));
  });
});

describe('taking part', () => {
  it('posts, helping others and RSVPs earn points within a cap per day; taking part back takes the points back', async () => {
    adminStore.replaceModules(ALL);
    for (let i = 0; i < 4; i += 1) builderParticipated(MAYA, 'post', `p-${i}`);
    builderParticipated(MAYA, 'helping', 'c-1');
    builderParticipated(MAYA, 'event_going', 'e-1');
    builderParticipated(MAYA, 'event_going', 'e-1');
    let card = (await getMyScorecard(maya()))!;
    expect(card.participation).toEqual({ post: PARTICIPATION.post.perDay, helping: 1, best_answer: 0, event_going: 1, event_attended: 0 });
    expect(card.points).toBe(PARTICIPATION.post.perDay * PARTICIPATION.post.points + PARTICIPATION.helping.points + PARTICIPATION.event_going.points);
    builderParticipated(MAYA, 'event_going', 'e-1', false);
    card = (await getMyScorecard(maya()))!;
    expect(card.participation.event_going).toBe(0);
    expect(demoBuilderNotes().some((n) => n.kind === 'builder_points')).toBe(false);
  });

  it('the scorecard shows taking part, the months earned so far, and lets the member choose their reward path', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ALL);
    builderParticipated(MAYA, 'post', 'p-1');
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const heading = await screen.findByRole('heading', { name: 'Pilot Builder points' }, W);
    const card = heading.closest('section')!;
    expect(await within(card).findByRole('heading', { name: 'Taking part' }, W)).toBeInTheDocument();
    expect(within(card).getByText('0 of 12 months of free membership earned so far.')).toBeInTheDocument();
    const group = within(card).getByRole('group', { name: 'Your reward path' });
    expect(within(group).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['emerging', 'talent', 'creator', 'talent_creator']);
    expect(within(group).queryByRole('radio', { name: /Studio/ })).not.toBeInTheDocument();
    await user.click(within(group).getByRole('radio', { name: 'Talent + Creator' }));
    await waitFor(async () => expect((await getMyScorecard(maya()))!.rewardPath).toBe('talent_creator'));
  });

  it('off: nothing is recorded', async () => {
    expect(builderParticipated(MAYA, 'post', 'p-9')).toBe(0);
  });
});

describe('the Super Admin panel', () => {
  it('adjusting needs a reason; free time waits for approval and is audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ALL);
    await confirmedBug();
    expect((await adjustPoints(joseph(), MAYA, 70, '  ')).ok).toBe(false);
    expect((await adjustPoints(maya(), MAYA, 70, 'mine')).ok).toBe(false);
    // No path chosen yet: the reward can't be approved.
    const first = (await getBuilderBoard(joseph()))!.pending[0]!;
    expect(first.path).toBe(null);
    expect((await decideReward(joseph(), first.id, 'approve')).ok).toBe(false);
    expect((await setRewardPath(maya(), 'studio' as never)).ok).toBe(false);
    expect((await setRewardPath(maya(), 'talent_creator')).ok).toBe(true);
    const user = userEvent.setup();
    renderAt('/admin', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Pilot Builders' }, W));
    const form = await screen.findByRole('form', { name: 'Adjust points for Maya Okafor' }, W);
    await user.type(within(form).getByLabelText('Points (+/−)'), '70');
    await user.type(within(form).getByLabelText('Reason (required)'), 'Found the sign-in bug at the meetup');
    await user.click(within(form).getByRole('button', { name: 'Adjust' }));
    await waitFor(() => expect(demoBuilderAudit().map((a) => a.action)).toContain('builder_adjust'));
    // Each level is N months on the member's chosen path, pending: 1 month, then 3 months.
    expect(await screen.findByRole('button', { name: 'Approve 1 month of Talent + Creator for Maya Okafor' }, W)).toBeInTheDocument();
    const approve = await screen.findByRole('button', { name: 'Approve 3 months of Talent + Creator for Maya Okafor' }, W);
    await user.click(approve);
    await waitFor(() => expect(demoBuilderAudit().map((a) => a.action)).toContain('builder_reward_approve'));
    expect((await getBuilderBoard(joseph()))!.pending.map((p) => [p.path, p.months])).toEqual([['talent_creator', 1]]);
    // Changing the path moves the pending reward; the approved one keeps its path.
    await setRewardPath(maya(), 'emerging');
    const rewards = (await getMyScorecard(maya()))!.rewards.filter((r) => r.kind === 'free_time');
    expect(rewards.map((r) => [r.status, r.path, r.months])).toEqual([['pending', 'emerging', 1], ['approved', 'talent_creator', 3]]);
    expect((await getMyScorecard(maya()))!.freeMonths).toBe(4);
  });

  it('the triage page offers the helpful tick only while points are on', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true });
    await fileBugV2(maya(), { category: 'broken', severity: 'minor', whatHappened: 'x', whereSeen: '', device: '', steps: '', attachments: [] });
    renderAt('/feedback', 'admin');
    await screen.findByRole('region', { name: 'Bug reports' }, W);
    expect(screen.queryByRole('checkbox', { name: /Helpful steps or screenshot/ })).not.toBeInTheDocument();
  });
});

describe('Collective+ rewards for testing (beta_rewards)', () => {
  const REWARDS = { ...ALL, beta_points: true, beta_rewards: true };

  it('off: no steps on the scorecard and no approved list in Admin', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ ...ALL, beta_points: true });
    await setRewardPath(maya(), 'talent');
    await adjustPoints(joseph(), MAYA, 100, 'Testing');
    expect((await getMyScorecard(maya()))!.steps).toBe(null);
    const board = (await getBuilderBoard(joseph()))!;
    expect(board.rewardsOn).toBe(false);
    expect(board.approved).toEqual([]);
    expect((await reverseReward(joseph(), 'x', 'why')).ok).toBe(false);
  });

  it('rewards on but Pilot points off: treated as off everywhere (steps, Admin approvals, Reverse)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ ...ALL, beta_points: false, beta_rewards: true });
    await setRewardPath(maya(), 'talent');
    await adjustPoints(joseph(), MAYA, 300, 'Testing');
    expect((await getMyScorecard(maya()))!.steps).toBe(null);
    const board = (await getBuilderBoard(joseph()))!;
    expect(board.rewardsOn).toBe(false);
    expect(board.approved).toEqual([]);
    expect((await reverseReward(joseph(), 'x', 'why')).ok).toBe(false);
    renderAt('/settings', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Collective+ months for testing' })).not.toBeInTheDocument();
  });

  it('on: the member sees their track, step, next step and months', { timeout: 25000 }, async () => {
    adminStore.replaceModules(REWARDS);
    await setRewardPath(maya(), 'talent');
    await adjustPoints(joseph(), MAYA, 110, 'Testing');
    const card = (await getMyScorecard(maya()))!;
    expect(card.steps).toMatchObject({ track: 'founding', cap: 18, step: 3, nextStep: 4, nextPoints: 150, toNext: 40, months: 3 });
    expect(card.rewards.filter((r) => r.kind === 'free_time').map((r) => r.level)).toEqual(['step_1', 'step_2', 'step_3']);
    expect(demoBuilderNotes().filter((n) => n.kind === 'builder_reward').map((n) => n.detail)).toEqual(['step']);
    renderAt('/settings', 'member');
    const steps = await screen.findByRole('region', { name: 'Collective+ months for testing' }, W);
    expect(within(steps).getByText('Step 3 of 12')).toBeInTheDocument();
    expect(within(steps).getByText('Founding Member: 12 steps, up to 18 months')).toBeInTheDocument();
    expect(within(steps).getByText('40 points to Step 4 (150 points)')).toBeInTheDocument();
    expect(within(steps).getByText('3 of 18 free months earned so far.')).toBeInTheDocument();
    expect(within(steps).getByRole('progressbar', { name: 'Progress to Step 4' })).toHaveAttribute('aria-valuenow', '20');
    expect(within(steps).getByText('Step 3, 100 points, reached')).toBeInTheDocument();
    expect(screen.getByText('Step 1: 1 month of Talent, waiting for the team’s approval')).toBeInTheDocument();
  });

  it('the Super Admin approves (it starts at once), then reverses with a reason; audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules(REWARDS);
    await setRewardPath(maya(), 'talent');
    await adjustPoints(joseph(), MAYA, 30, 'Testing');
    const user = userEvent.setup();
    renderAt('/admin', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Pilot Builders' }, W));
    expect(await screen.findByText(/Approving starts the month right away/, undefined, W)).toBeInTheDocument();
    expect(screen.getByText('No approved months yet.')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Approve 1 month of Talent for Maya Okafor' }, W));
    await waitFor(() => expect(demoBuilderAudit().map((a) => a.action)).toContain('builder_reward_approve'));
    const form = await screen.findByRole('form', { name: 'Reverse 1 month of Talent for Maya Okafor' }, W);
    expect(screen.getByText('Maya Okafor · Step 1: 1 month of Talent')).toBeInTheDocument();
    expect(screen.getByText(/^Talent: .+ to .+$/)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Reverse' })).toBeDisabled();
    await user.type(within(form).getByLabelText('Reason (required)'), 'Points were added by mistake');
    await user.click(within(form).getByRole('button', { name: 'Reverse' }));
    await waitFor(() => expect(demoBuilderAudit().map((a) => a.action)).toContain('builder_reward_reverse'));
    expect(demoBuilderNotes().filter((n) => n.kind === 'builder_reward').map((n) => n.detail)).toEqual(['step', 'started', 'reversed']);
    expect((await getMyScorecard(maya()))!.rewards.find((r) => r.level === 'step_1')!.status).toBe('reversed');
    expect((await reverseReward(joseph(), (await getMyScorecard(maya()))!.rewards.find((r) => r.level === 'step_1')!.id, '  ')).ok).toBe(false);
  });

  it('a second approved month follows the first, never overlapping', async () => {
    adminStore.replaceModules(REWARDS);
    await setRewardPath(maya(), 'emerging');
    await adjustPoints(joseph(), MAYA, 60, 'Testing');
    const [a, b] = (await getBuilderBoard(joseph()))!.pending;
    await decideReward(joseph(), a!.id, 'approve');
    await decideReward(joseph(), b!.id, 'approve');
    const approved = (await getBuilderBoard(joseph()))!.approved;
    const first = approved.find((r) => r.id === a!.id)!.grants[0]!;
    const second = approved.find((r) => r.id === b!.id)!.grants[0]!;
    expect(first.kind).toBe('tier_grant');
    expect(second.startsAt).toBe(first.endsAt);
  });
});
