/** Creative Coffee's page: joining, this round's partner and marks, pausing and leaving, and the Super Admin's round panel. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { CoffeeApi, CoffeeState } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSignedIn: () => who.signedIn }));
import Screen from '../../ui/Screen';

const me = { how: 'either' as const, area: 'Elizabeth, NJ', about: 'Writing horror', paused: false, joined_at: '2026-12-30T10:00:00.000Z' };
const round = { id: 'round-aaaaaaaaaaaa', starts_on: '2027-01-04', ends_on: '2027-01-18' };
const pair = { id: 'pair-aaaaaaaaaaaa', round_id: round.id, starts_on: round.starts_on, ends_on: round.ends_on, open: true, mark: null,
  partners: [{ gone: false, handle: 'sam', display_name: 'Sam Okafor', how: 'video' as const, area: '', about: 'Cinematography' }] };
const state = (over: Partial<CoffeeState> = {}): CoffeeState => ({ me, round, pair, past: [], can_run: false, ...over });
function fakeApi(data: CoffeeState | null = state(), over: Partial<CoffeeApi> = {}) {
  return {
    state: vi.fn(async () => data),
    save: vi.fn(async (d) => ({ ok: true as const, value: { ...me, ...d } })),
    leave: vi.fn(async () => true), mark: vi.fn(async () => true),
    admin: vi.fn(async () => ({ members: 12, paused: 2, rounds: [] })),
    startRound: vi.fn(async () => ({ ok: true as const, value: { groups: 5, unpaired: 0, people: 10 } })),
    closeRound: vi.fn(async () => true),
    ...over,
  } as unknown as CoffeeApi & Record<string, ReturnType<typeof vi.fn>>;
}
const show = (api: CoffeeApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
beforeEach(() => { who.signedIn = true; });

describe('Creative Coffee', () => {
  it('lets a new member join with how they’d like to meet', async () => {
    const api = fakeApi(state({ me: null, round: null, pair: null }));
    show(api);
    expect(await screen.findByRole('heading', { name: 'Join Creative Coffee' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('In person'));
    await userEvent.type(screen.getByLabelText('Your area (optional)'), 'Newark');
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(api.save).toHaveBeenCalledWith({ how: 'in_person', area: 'Newark', about: '', paused: false });
  });

  it('shows this round’s partner with a way to message them, and marks the chat', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByText('Sam Okafor')).toBeInTheDocument();
    expect(screen.getByText('Would love to talk about: Cinematography')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message Sam Okafor from their profile' })).toHaveAttribute('href', '/members/sam');
    await userEvent.click(screen.getByRole('button', { name: 'We met' }));
    expect(api.mark).toHaveBeenCalledWith('pair-aaaaaaaaaaaa', 'met');
    expect(screen.queryByRole('heading', { name: 'Team: rounds' })).not.toBeInTheDocument();
  });

  it('says so when a member wasn’t paired, and pauses and leaves', async () => {
    const api = fakeApi(state({ pair: null }));
    show(api);
    expect(await screen.findByText(/weren’t paired this round/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ paused: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, leave' }));
    expect(api.leave).toHaveBeenCalled();
  });

  it('shows a partner who left as gone', async () => {
    show(fakeApi(state({ pair: { ...pair, partners: [{ gone: true, handle: null, display_name: null, how: null, area: '', about: '' }] } })));
    expect(await screen.findByText('This member is no longer available.')).toBeInTheDocument();
  });

  it('gives the Super Admin the round panel: counts, start and close', async () => {
    const api = fakeApi(state({ round: null, pair: null, can_run: true }));
    const { unmount } = show(api);
    expect(await screen.findByText('12 members in, 2 paused.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start a round' }));
    expect(api.startRound).toHaveBeenCalledWith('', '');
    expect(await screen.findByRole('status')).toHaveTextContent('5 pairs or groups');
    unmount();
    const open = fakeApi(state({ can_run: true }));
    show(open);
    await userEvent.click(await screen.findByRole('button', { name: 'Close this round' }));
    expect(open.closeRound).toHaveBeenCalledWith('round-aaaaaaaaaaaa');
  });

  it('says so when it can’t load, and asks visitors to sign in', async () => {
    const a = show(fakeApi(null));
    expect(await screen.findByText('Creative Coffee couldn’t be loaded.')).toBeInTheDocument();
    a.unmount();
    who.signedIn = false;
    show(fakeApi());
    expect(screen.getByText('Sign in to join Creative Coffee')).toBeInTheDocument();
  });
});
