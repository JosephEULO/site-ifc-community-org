/** The Send Feedback card (switch feedback_card, FEEDBACK-001) in the preview. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { demoFeedbackCard, resetDemoFeedbackCard, shotProblem, useFeedbackCard } from '@/core/feedback/card';
import { clearRecentErrors, noteError, recentErrors } from '@/core/feedback/recentErrors';
import { resetDemoFeedback } from '@/core/feedback';
import { useLayoutStore } from '@/core/layout';
import { FeedbackCard } from './FeedbackCard';
import { FeedbackSentWith } from './FeedbackSentWith';
import { platformButtonClass, platformButtonWrapClass } from '@/design-system';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };

function renderCard(type: 'bug' | 'idea' | 'question' = 'bug', onClose = vi.fn()) {
  useSession.setState({ accountId: 'member' });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <button type="button">Opener</button>{/* i18n-ignore */}
        <FeedbackCard initialType={type} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onClose;
}
function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const png = (name = 'shot.png', size = 2000, type = 'image/png') => new File([new Uint8Array(size)], name, { type });

beforeEach(() => {
  adminStore.replaceModules({ feedback_card: true });
  resetDemoFeedbackCard();
  resetDemoFeedback();
  clearRecentErrors();
  useFeedbackCard.setState({ open: false, type: 'bug', onClose: null });
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe('the card', () => {
  it('opens on the type it was given; Bug, Idea and Question are a radio group that changes the prompt', async () => {
    const user = userEvent.setup();
    renderCard('idea');
    const group = await screen.findByRole('radiogroup', { name: 'What kind of feedback' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Bug', 'Idea', 'Question']);
    expect(within(group).getByRole('radio', { name: 'Idea' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('What happened, or what would help?')).toHaveAttribute('placeholder', 'What would you like, and what would it help you do?');
    await user.click(within(group).getByRole('radio', { name: 'Bug' }));
    expect(within(group).getByRole('radio', { name: 'Bug' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: 'Idea' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByLabelText('What happened, or what would help?')).toHaveAttribute('placeholder', 'What happened, and what did you expect instead?');
    // Arrow keys move the choice, and only the chosen one is in the tab order.
    within(group).getByRole('radio', { name: 'Bug' }).focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(within(group).getByRole('radio', { name: 'Question' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: 'Question' })).toHaveFocus();
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });

  it('counts characters and keeps Send off until there is something to send', async () => {
    const user = userEvent.setup();
    renderCard();
    const send = await screen.findByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    expect(screen.getByText('0 / 2,000')).toBeInTheDocument();
    await user.type(screen.getByLabelText('What happened, or what would help?'), 'Broken');
    expect(screen.getByText('6 / 2,000')).toBeInTheDocument();
    expect(send).toBeEnabled();
    await user.clear(screen.getByLabelText('What happened, or what would help?'));
    await user.type(screen.getByLabelText('What happened, or what would help?'), '   ');
    expect(send).toBeDisabled();
  });

  it('attaches one screenshot with a thumbnail, removes it, and refuses other kinds and big files', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderCard();
    await screen.findByRole('dialog');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('image/png,image/jpeg,image/webp');
    await user.upload(input, png());
    expect(await screen.findByRole('img', { name: 'Your screenshot' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove shot.png' }));
    expect(screen.queryByRole('img', { name: 'Your screenshot' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attach Screenshot' })).toBeInTheDocument();
    await user.upload(input, png('anim.gif', 100, 'image/gif'));
    expect(screen.getByRole('alert')).toHaveTextContent('Attach a PNG, JPEG or WebP image.');
    await user.upload(input, png('big.png', 3 * 1024 * 1024 + 1));
    expect(screen.getByRole('alert')).toHaveTextContent('Screenshots can be up to 3 MB.');
    expect(shotProblem({ type: 'image/webp', size: 3 * 1024 * 1024 })).toBeNull();
  });

  it('keeps focus inside, and Escape closes it', async () => {
    const user = userEvent.setup();
    const onClose = renderCard();
    const dialog = await screen.findByRole('dialog', { name: 'Send Feedback' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let i = 0; i < 12; i++) await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('the ✕ closes it', async () => {
    const user = userEvent.setup();
    const onClose = renderCard();
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('a question is sent with the page and recent errors, thanks the member, then closes', async () => {
    const user = userEvent.setup();
    noteError(new Error('Failed at https://x.example/a?token=secret'));
    const onClose = renderCard('question');
    await user.type(await screen.findByLabelText('What happened, or what would help?'), 'How do I change my handle?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks — it’s with the team');
    const sent = demoFeedbackCard()[0]!;
    expect(sent.kind).toBe('question');
    expect(sent.input.errors).toEqual(['Error: Failed at https://x.example/a']);
    expect('email' in sent.input).toBe(false);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 4000 });
  });
});

describe('what the team sees (Sent with it)', () => {
  async function sendQuestionAsMember() {
    const user = userEvent.setup();
    renderCard('question');
    await user.type(await screen.findByLabelText('What happened, or what would help?'), 'Where are my drafts?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('status');
    return demoFeedbackCard()[0]!;
  }
  function renderPanel(accountId: string, id: string) {
    useSession.setState({ accountId });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FeedbackSentWith kind="question" id={id} /></QueryClientProvider>);
  }

  it('a moderator sees the page but not the email, with a note that the Super Admin can', async () => {
    const sent = await sendQuestionAsMember();
    renderPanel('moderator', sent.id);
    const panel = await screen.findByTestId('feedback-sent-with');
    expect(panel).toHaveTextContent('Email visible to Super Admin');
    expect(panel).not.toHaveTextContent('@members.example');
  });

  it('the Super Admin sees the sign-in email', async () => {
    const sent = await sendQuestionAsMember();
    renderPanel('admin', sent.id);
    const panel = await screen.findByTestId('feedback-sent-with');
    expect(panel).toHaveTextContent('@members.example');
    expect(panel).not.toHaveTextContent('Email visible to Super Admin');
  });

  it('a member sees nothing', async () => {
    const sent = await sendQuestionAsMember();
    renderPanel('member', sent.id);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('feedback-sent-with')).not.toBeInTheDocument();
  });
});

describe('the shared platform button style', () => {
  it('keeps its class lists (the sign-in page now draws the official provider buttons instead, SIGNIN-BRAND-001)', async () => {
    // The class lists the sign-in page had before platformButtonClass was shared (review of PR #121).
    expect(platformButtonWrapClass).toBe('flex flex-wrap items-center justify-center gap-2 border border-line bg-surface-2 px-4 py-3 text-sm transition hover:border-tungsten disabled:opacity-60');
    expect(platformButtonClass).toBe('flex items-center justify-center gap-2 border border-line bg-surface-2 px-4 py-3 text-sm transition hover:border-tungsten disabled:opacity-60');
    adminStore.replaceModules({});
    renderAt('/sign-in', 'visitor');
    const google = await screen.findByRole('button', { name: /Continue with Google/ }, W);
    expect(google.className).toBe('signin-brand signin-brand-google');
  });
});

describe('recent errors', () => {
  it('keeps the last five, trimmed, without tokens or addresses, and never objects', () => {
    for (let i = 1; i <= 7; i++) noteError(`Error ${i} for me@example.test`);
    noteError({ password: 'x' });
    expect(recentErrors()).toEqual(['Error 3 for [email]', 'Error 4 for [email]', 'Error 5 for [email]', 'Error 6 for [email]', 'Error 7 for [email]']);
    noteError('x'.repeat(900));
    expect(recentErrors().at(-1)!.length).toBeLessThanOrEqual(300);
  });
});

describe('where it opens', () => {
  it('Help: with the card on, Report a bug, Share an idea and Ask a question open it on that type', { timeout: 25000 }, async () => {
    const user = userEvent.setup();
    renderAt('/help');
    await user.click(await screen.findByRole('button', { name: 'Ask a question' }, W));
    const dialog = await screen.findByRole('dialog', { name: 'Send Feedback' });
    expect(within(dialog).getByRole('radio', { name: 'Question' })).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Share an idea' })[0]!);
    expect(within(await screen.findByRole('dialog')).getByRole('radio', { name: 'Idea' })).toHaveAttribute('aria-checked', 'true');
  });

  it('Help: with the card off, the page is as before (no card buttons)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({});
    renderAt('/help');
    await screen.findByRole('heading', { name: 'Report a bug' }, W);
    expect(screen.queryByRole('button', { name: 'Ask a question' })).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Report a bug' })).toBeInTheDocument();
  });

  it('Report a Bug: the card opens on Bug as the page loads', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ feedback_card: true, report_bug: true });
    renderAt('/report-bug');
    const dialog = await screen.findByRole('dialog', { name: 'Send Feedback' }, W);
    expect(within(dialog).getByRole('radio', { name: 'Bug' })).toHaveAttribute('aria-checked', 'true');
  });

  it('Suggest a Feature: the idea form becomes a button that opens the card on Idea', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ feedback_card: true, feature_suggestions: true });
    const user = userEvent.setup();
    renderAt('/ideas');
    await user.click(await screen.findByRole('button', { name: 'Share an idea' }, W));
    expect(within(await screen.findByRole('dialog')).getByRole('radio', { name: 'Idea' })).toHaveAttribute('aria-checked', 'true');
    await act(async () => { useFeedbackCard.getState().hide(); });
  });
});
