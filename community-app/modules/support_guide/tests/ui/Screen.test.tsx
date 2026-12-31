/** The Support Guide's page: only the Super Admin sees it; asking, "Did that do it?", approving an answer, the log. */
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Answer, Api, Entry, Reply } from '../../client/api';

const who = vi.hoisted(() => ({ admin: true }));
vi.mock('@/core/public', async (load) => ({ ...(await load<typeof import('@/core/public')>()), isSuperAdmin: () => who.admin }));
import Screen from '../../ui/Screen';

const REPLY: Reply = { id: 7, text: 'Open Settings, then Your data.\n\nDid that do it?', action: 'answered', reason: null, wordsBy: 'answer', source: { label: 'Privacy Policy', url: 'https://community.theindiefilmcollective.org/privacy-policy' }, draft: true };
const ANSWER: Answer = { id: 1, slug: 'a', topic: 'Joining', question: 'Is it free?', otherWords: ['cost'], answer: 'Yes.', sourceLabel: 'Home page', sourceUrl: 'https://www.theindiefilmcollective.org/', isFix: false, status: 'draft', updatedAt: '2026-12-23T00:00:00.000Z' };
const ENTRY: Entry = { id: 3, at: '2026-12-23T20:00:00.000Z', guide: 'support', question: 'Which lens?', answer: 'I don’t have that yet.', action: 'unanswered', reason: null, wordsBy: 'rule', usedAnswerIds: [], sourceUrl: null, helped: null, handledAt: null, alert: null };
const make = (o: Partial<Api> = {}): Api => ({
  ask: async () => ({ ok: true, value: REPLY }), answers: async () => ({ answers: [ANSWER], aiReady: false }), save: async () => ({ ok: true, value: ANSWER }),
  log: async () => ({ entries: [ENTRY], total: 4, waiting: 1 }), mark: async () => ({ ok: true, value: ENTRY }), ...o,
});
const show = (api: Api) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('support_guide screen', () => {
  it('anyone but the Super Admin is told it isn’t open', () => {
    who.admin = false; show(make()); who.admin = true;
    expect(screen.getByRole('heading', { name: 'Audrey, the Support Guide, isn’t open yet' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('answers a question with its page, says it is a draft, and saves whether it helped', async () => {
    const mark = vi.fn<Api['mark']>().mockResolvedValue({ ok: true, value: ENTRY });
    show(make({ mark }));
    await userEvent.type(screen.getByLabelText('Your question'), 'How do I get my data?');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText(/Did that do it\?/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', REPLY.source!.url);
    expect(screen.getByText(/draft you haven’t approved/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'No, I need more help' }));
    expect(mark).toHaveBeenCalledWith(7, { helped: false });
    expect(await screen.findByText(/on the list for a person/)).toBeInTheDocument();
  });

  it('an example asks itself', async () => {
    const ask = vi.fn<Api['ask']>().mockResolvedValue({ ok: true, value: REPLY });
    show(make({ ask }));
    await userEvent.click(screen.getByRole('button', { name: 'What camera should I buy?' }));
    expect(ask).toHaveBeenCalledWith('What camera should I buy?');
  });

  it('a refusal shows in plain words', async () => {
    show(make({ ask: async () => ({ ok: false, errors: ['Keep it to 600 characters.'] }) }));
    await userEvent.type(screen.getByLabelText('Your question'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Keep it to 600 characters.');
    expect(screen.getByRole('alert')).toHaveTextContent('call or text 988'); // whatever failed
  });

  it('approves an answer, and marks a log entry done', async () => {
    const save = vi.fn<Api['save']>().mockResolvedValue({ ok: true, value: ANSWER });
    const mark = vi.fn<Api['mark']>().mockResolvedValue({ ok: true, value: ENTRY });
    show(make({ save, mark }));
    await userEvent.click(screen.getByRole('button', { name: 'Answers' }));
    expect(await screen.findByText(/1 of 1 answers are drafts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve: Is it free?' }));
    expect(save).toHaveBeenCalledWith({ status: 'approved' }, 1);
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByText('1 of 4 wait for a person.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark as done: Which lens?' }));
    expect(mark).toHaveBeenCalledWith(3, { handled: true });
  });

  it('the form to change an answer takes the keyboard, and gives it back when it closes', async () => {
    show(make());
    await userEvent.click(screen.getByRole('button', { name: 'Answers' }));
    const change = await screen.findByRole('button', { name: 'Change: Is it free?' });
    await userEvent.click(change);
    expect(screen.getByRole('heading', { name: 'Change this answer' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(change).toHaveFocus();
  });

  it('the log says when an alert’s email didn’t go', async () => {
    render(<MemoryRouter><Screen api={make({ log: async () => ({ entries: [{ ...ENTRY, action: 'handoff', reason: 'distress', alert: 'email_failed' }], total: 1, waiting: 1 }) })} start="log" /></MemoryRouter>);
    expect(await screen.findByText('Alerted on the site, but the email didn’t go')).toBeInTheDocument();
  });

  it('an alert’s link opens the page on its log', async () => {
    render(<MemoryRouter><Screen api={make()} start="log" /></MemoryRouter>);
    expect(await screen.findByText('1 of 4 wait for a person.')).toBeInTheDocument();
  });
});
