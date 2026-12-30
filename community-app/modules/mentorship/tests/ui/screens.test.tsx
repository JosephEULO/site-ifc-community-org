/** mentorship's pages: browsing and asking, my mentoring, a pairing's thread, and Manage for the team only. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import MentorsScreen from '../../ui/MentorsScreen';
import MyMentoringScreen from '../../ui/MyMentoringScreen';
import PairScreen from '../../ui/PairScreen';
import ManageScreen, { type ManageApi } from '../../ui/ManageScreen';
import type { Mentor, Mine, Thread } from '../../client/api';

const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
const mara: Mentor = { id: 'm1', name: 'Mara Okafor', handle: 'mara', topics: ['directing', 'casting'], roles: ['Director'], bio: 'Ten years in indie film.', capacity: 2, open: 1 };

describe('mentorship screens', () => {
  it('lists mentors and sends a request with a note', async () => {
    const sendRequest = vi.fn(() => ok({ id: 'r1' }));
    wrap(<MentorsScreen api={{ listMentors: () => ok({ mentors: [mara] }), sendRequest }} />);
    expect(await screen.findByRole('link', { name: 'Mara Okafor' })).toHaveAttribute('href', '/members/mara');
    expect(screen.getByText('directing')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ask to be mentored' }));
    await userEvent.type(screen.getByRole('textbox', { name: /short note/ }), 'I’m prepping my first short.');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(sendRequest).toHaveBeenCalledWith('m1', 'I’m prepping my first short.');
    expect(await screen.findByRole('status')).toHaveTextContent('Your request went to Mara Okafor.');
  });

  it('shows requests to me with Accept, and my pairings named from my side', async () => {
    const mine: Mine = {
      mentor: { topics: ['editing'], roles: [], bio: '', capacity: 2, status: 'approved' },
      sent: [],
      received: [{ id: 'r9', note: 'Can you look at my cut?', status: 'pending', createdAt: '2026-12-30T10:00:00Z', other: { name: 'Rosa Vega', handle: 'rosa' } }],
      pairs: [{ id: 'p1', status: 'active', startedAt: '2026-12-01T10:00:00Z', endedAt: null, endReason: '', checkinEveryDays: 14, lastCheckinAt: null, nextCheckinAt: '2026-12-15T10:00:00Z', mentor: null, mentee: { name: 'Sam Lee', handle: 'sam' }, you: 'mentor' }],
    };
    const answerRequest = vi.fn(() => ok({ status: 'accepted' }));
    wrap(<MyMentoringScreen api={{ getMine: () => ok(mine), saveMentorProfile: vi.fn(), answerRequest }} />);
    expect(await screen.findByText('Mentoring Sam Lee')).toBeInTheDocument();
    expect(screen.getByText('Can you look at my cut?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(answerRequest).toHaveBeenCalledWith('r9', 'accept');
    expect(screen.getByRole('button', { name: 'Pause new requests' })).toBeInTheDocument();
  });

  it('shows a pairing’s thread and lets a member write', async () => {
    const thread: Thread = {
      pair: { id: 'p1', status: 'active', startedAt: '2026-12-01T10:00:00Z', endedAt: null, endReason: '', checkinEveryDays: 14, lastCheckinAt: null, nextCheckinAt: '2026-12-15T10:00:00Z', mentor: { name: 'Mara Okafor', handle: 'mara' }, mentee: { name: 'Rosa Vega', handle: 'rosa' } },
      you: 'mentee', canWrite: true,
      messages: [{ id: 'x1', mine: true, by: 'mentee', body: 'Thanks for saying yes!', at: '2026-12-01T10:00:00Z' }],
    };
    const postMessage = vi.fn(() => ok({ id: 'x2' }));
    wrap(<PairScreen id="p1" api={{ getThread: () => ok(thread), postMessage, checkIn: vi.fn(), endPair: vi.fn(), reportPair: vi.fn() }} />);
    expect(await screen.findByRole('heading', { name: 'Mentored by Mara Okafor' })).toBeInTheDocument();
    expect(screen.getByText('Thanks for saying yes!')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a message' }), 'See you Friday');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(postMessage).toHaveBeenCalledWith('p1', 'See you Friday');
  });

  it('keeps Manage for the team', () => {
    const api = { getManaged: vi.fn() } as unknown as ManageApi;
    wrap(<ManageScreen api={api} />);
    expect(screen.getByText('Only moderators and the Super Admin can manage mentorship.')).toBeInTheDocument();
    expect(api.getManaged).not.toHaveBeenCalled();
  });
});
