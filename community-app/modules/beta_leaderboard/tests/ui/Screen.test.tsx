/** Pilot HQ › Leaderboard: the tabs, the rows, cheers (one a day), leaving the board, before Pilot points start, guests, a failed load. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { Board, BoardApi, TabId } from '../../client/api';

const env = vi.hoisted(() => ({ signedIn: true, switches: {} as Record<string, boolean> }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => env.signedIn,
  isSwitchOn: (id: string) => Boolean(env.switches[id]),
}));
import Screen from '../../ui/Screen';

const board = (over: Partial<Board> = {}): Board => ({
  tab: 'phase', tabs: ['phase', 'helpful', 'collaborators', 'community', 'bugs', 'all'], points_on: true, counts: true,
  phase: { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
  rows: [
    { rank: 1, profile_id: 'a', name: 'Ann Lee', handle: 'ann', points: 42, me: false, cheers: 3 },
    { rank: 2, profile_id: 'b', name: 'Ben Ode', handle: 'ben', points: 30, me: true, cheers: 1 },
  ],
  me: { rank: 2, points: 30 }, hidden: false, cheers_on: true, cheered_today: null,
  ...over,
});
const api = (b: Board | null = board()): BoardApi => ({
  board: vi.fn(async (tab: TabId) => (b ? { ...b, tab } : null)),
  cheer: vi.fn(async () => ({ ok: true as const })),
  takeBack: vi.fn(async () => ({ ok: true as const })),
  setHidden: vi.fn(async () => ({ ok: true as const })),
});
const show = (a: BoardApi) => render(<MemoryRouter><Screen api={a} /></MemoryRouter>);

beforeEach(() => { env.signedIn = true; env.switches = { beta_to_test: true, beta_leaderboard_cheers: true }; });

describe('Leaderboard', () => {
  it('shows the six tabs, the rows and your place', async () => {
    show(api());
    expect(await screen.findByTestId('board')).toBeInTheDocument();
    for (const name of ['This phase', 'Most helpful', 'Top collaborators', 'Community builders', 'Bug hunters', 'All time']) expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ann Lee' })).toHaveAttribute('href', '/members/ann');
    expect(screen.getAllByTestId('row-points').map((e) => e.textContent)).toEqual(['42 points', '30 points']);
    expect(screen.getByText('You’re number 2 here, with 30 points.'.replace('’', "'"))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Leaderboard' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'To test' })).toBeInTheDocument();
  });

  it('switching tabs loads that tab', async () => {
    const a = api();
    show(a);
    await screen.findByTestId('board');
    fireEvent.click(screen.getByRole('tab', { name: 'Bug hunters' }));
    await waitFor(() => expect(a.board).toHaveBeenLastCalledWith('bugs'));
    expect(screen.getByRole('tab', { name: 'Bug hunters' })).toHaveAttribute('aria-selected', 'true');
  });

  it('cheers: a button for others, never for you, and one a day', async () => {
    const a = api();
    show(a);
    await screen.findByTestId('board');
    expect(screen.queryByRole('button', { name: 'Cheer Ben Ode' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cheer Ann Lee' }));
    await waitFor(() => expect(a.cheer).toHaveBeenCalledWith('a'));
    expect(await screen.findByText('You cheered Ann Lee.')).toBeInTheDocument();
  });

  it('after today’s cheer: no more cheer buttons, and it can be taken back', async () => {
    const a = api(board({ cheered_today: { profile_id: 'a', name: 'Ann Lee' } }));
    show(a);
    await screen.findByTestId('board');
    expect(screen.queryByRole('button', { name: /^Cheer / })).not.toBeInTheDocument();
    expect(screen.getByText('You cheered Ann Lee today.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take back today\'s cheer' }));
    await waitFor(() => expect(a.takeBack).toHaveBeenCalled());
  });

  it('cheers switched off: no cheer counts or buttons', async () => {
    show(api(board({ cheers_on: false, rows: board().rows.map(({ cheers: _c, ...r }) => r) })));
    await screen.findByTestId('board');
    expect(screen.queryByRole('button', { name: /^Cheer / })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cheers' })).not.toBeInTheDocument();
  });

  it('leaving the board, and coming back', async () => {
    const a = api();
    show(a);
    fireEvent.click(await screen.findByRole('button', { name: 'Leave the leaderboard' }));
    await waitFor(() => expect(a.setHidden).toHaveBeenCalledWith(true));
    const b = api(board({ hidden: true, me: null }));
    show(b);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Come back to the leaderboard' }))[0]!);
    await waitFor(() => expect(b.setHidden).toHaveBeenCalledWith(false));
  });

  it('before Pilot points start, the Pilot tabs say so', async () => {
    show(api(board({ points_on: false, counts: false, rows: [], me: null })));
    expect(await screen.findByText(/Pilot points start counting when the pilot begins/)).toBeInTheDocument();
  });

  it('guests are asked to sign in, and a failed load offers to try again', async () => {
    env.signedIn = false;
    const a = api();
    const { unmount } = show(a);
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(a.board).not.toHaveBeenCalled();
    unmount();
    env.signedIn = true;
    show(api(null));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
