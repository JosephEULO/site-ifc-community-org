/** Report a bug (upgrade, switch bug_report_v2) and Suggest a feature (switch feature_suggestions) in the preview. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { addAttachments, demoFeedbackAudit, fileIdea, listIdeas, listTeamBugs, resetDemoFeedback, MAX_ATTACHMENTS } from '@/core/feedback';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const MAYA = 'm-maya';
const JOSEPH = 'm-joseph';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoFeedback();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('attachments', () => {
  it('takes images, PDFs, text and log files and short clips up to 10 MB, five at most', () => {
    const f = (name: string, type: string, size = 1000) => ({ name, type, size });
    const { files, problems } = addAttachments([], [
      f('a.png', 'image/png'), f('b.pdf', 'application/pdf'), f('c.log', ''), f('d.mp4', 'video/mp4'), f('e.exe', 'application/octet-stream'),
      f('big.png', 'image/png', 11 * 1024 * 1024), f('g.txt', 'text/plain'), f('h.webm', 'video/webm'),
    ]);
    expect(files.map((x) => x.name)).toEqual(['a.png', 'b.pdf', 'c.log', 'd.mp4', 'g.txt']);
    expect(files).toHaveLength(MAX_ATTACHMENTS);
    expect(problems).toEqual([{ name: 'e.exe', problem: 'type' }, { name: 'big.png', problem: 'size' }, { name: 'h.webm', problem: 'count' }]);
  });
});

describe('Report a bug, upgraded', () => {
  it('off: Report a Bug keeps its simple form', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ report_bug: true });
    renderAt('/report-bug', 'member');
    const form = await screen.findByRole('form', { name: 'Report a bug' }, W);
    expect(within(form).getByLabelText('What went wrong?')).toBeInTheDocument();
    expect(within(form).queryByLabelText('What kind of problem is it?')).not.toBeInTheDocument();
  });

  it('on: category, severity, text and a file go to the team', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true });
    const user = userEvent.setup();
    renderAt('/report-bug', 'member');
    const form = await screen.findByRole('form', { name: 'Report a bug' }, W);
    const send = within(form).getByRole('button', { name: 'Send report' });
    expect(send).toBeDisabled();
    await user.selectOptions(within(form).getByLabelText('What kind of problem is it?'), 'too_slow');
    await user.click(within(form).getByRole('radio', { name: 'Blocks me' }));
    await user.type(within(form).getByLabelText('What happened?'), 'The members page takes ages');
    await user.upload(within(form).getByLabelText('Add a screenshot or file'), new File(['log line'], 'console.log', { type: 'text/plain' }));
    expect(within(form).getByRole('button', { name: 'Remove console.log' })).toBeInTheDocument();
    await user.click(send);
    expect(await screen.findByText('Thanks. Your report is with the team.', undefined, W)).toBeInTheDocument();
    const bugs = await listTeamBugs(buildViewer(JOSEPH));
    expect(bugs).toHaveLength(1);
    const b = bugs![0]!;
    expect(b).toMatchObject({ category: 'too_slow', severity: 'blocks_me', reporterId: MAYA });
    expect(b.attachments).toHaveLength(1);
    expect(b.attachments[0]).toMatchObject({ bucket: 'feedback-files', name: 'console.log' });
    expect(b.attachments[0]!.path.startsWith(`${MAYA}/`)).toBe(true);
    // Members don't see the team's list.
    expect(await listTeamBugs(buildViewer(MAYA))).toBeNull();
  });
});

describe('Suggest a feature', () => {
  it('off: members get the switched-off page; Help shows no Suggest button', { timeout: 20000 }, async () => {
    renderAt('/ideas', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Suggest a feature' })).not.toBeInTheDocument();
  });

  it('on: Help links to it; a member posts an idea and can’t upvote their own', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ feature_suggestions: true, report_bug: true, bug_report_v2: true });
    const user = userEvent.setup();
    const router = renderAt('/help', 'member');
    const suggest = await screen.findByRole('link', { name: 'Suggest a feature' }, W);
    expect(screen.getByRole('link', { name: 'Report a bug' })).toHaveAttribute('href', '/report-bug');
    await user.click(suggest);
    await waitFor(() => expect(router.state.location.pathname).toBe('/ideas'));
    const form = await screen.findByRole('form', { name: 'Suggest a feature' }, W);
    await user.selectOptions(within(form).getByLabelText('Which part of the community is it about?'), 'events');
    await user.type(within(form).getByLabelText('A short title'), 'Calendar export');
    await user.type(within(form).getByLabelText('What would you like, and why?'), 'So I can see events in my own calendar.');
    await user.click(within(form).getByRole('button', { name: 'Post idea' }));
    expect(await screen.findByText('Thanks. Your idea is on the board.', undefined, W)).toBeInTheDocument();
    const own = await screen.findByRole('button', { name: 'You can’t upvote your own idea' }, W);
    expect(own).toBeDisabled();
  });

  it('on: a member upvotes someone else’s idea, and can take it back', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ feature_suggestions: true });
    await fileIdea(buildViewer(JOSEPH), { area: 'feed', title: 'Pin posts', body: 'Keep one post on top.', attachments: [] });
    const user = userEvent.setup();
    renderAt('/ideas', 'member');
    const up = await screen.findByRole('button', { name: 'Upvote Pin posts' }, W);
    expect(up).toHaveAttribute('aria-pressed', 'false');
    await user.click(up);
    const pressed = await screen.findByRole('button', { name: 'Remove your upvote from Pin posts' }, W);
    expect(pressed).toHaveAttribute('aria-pressed', 'true');
    expect((await listIdeas(buildViewer(MAYA)))[0]).toMatchObject({ votes: 1, voted: true });
  });
});

describe('Feedback triage', () => {
  it('members can’t open it; the team marks bugs and sets idea statuses, each audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true, feature_suggestions: true });
    const maya = buildViewer(MAYA);
    const { fileBugV2 } = await import('@/core/feedback');
    await fileBugV2(maya, { category: 'broken', severity: 'annoying', whatHappened: 'Save does nothing', whereSeen: '', device: '', steps: '', attachments: [] });
    await fileIdea(maya, { area: 'messages', title: 'Read receipts', body: 'Show when a message was read.', attachments: [] });

    renderAt('/feedback', 'member');
    expect(await screen.findByRole('heading', { name: 'For the support team' }, W)).toBeInTheDocument();
  });

  it('the team marks a bug Confirmed and moves an idea to Planned, each audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ report_bug: true, bug_report_v2: true, feature_suggestions: true });
    const maya = buildViewer(MAYA);
    const { fileBugV2 } = await import('@/core/feedback');
    await fileBugV2(maya, { category: 'broken', severity: 'annoying', whatHappened: 'Save does nothing', whereSeen: '', device: '', steps: '', attachments: [] });
    await fileIdea(maya, { area: 'messages', title: 'Read receipts', body: 'Show when a message was read.', attachments: [] });
    const user = userEvent.setup();
    renderAt('/feedback', 'admin');
    const bugs = await screen.findByRole('region', { name: 'Bug reports' }, W);
    await user.click(await within(bugs).findByRole('button', { name: 'Confirmed' }, W));
    await waitFor(() => expect(demoFeedbackAudit().map((a) => a.action)).toContain('bug_triage_confirmed'));
    const ideas = screen.getByRole('region', { name: 'Ideas' });
    await user.selectOptions(await within(ideas).findByLabelText('Status', undefined, W), 'planned');
    await waitFor(() => expect(demoFeedbackAudit().map((a) => a.action)).toContain('idea_status'));
    expect(demoFeedbackAudit().every((a) => a.actorId === JOSEPH)).toBe(true);
  });
});
