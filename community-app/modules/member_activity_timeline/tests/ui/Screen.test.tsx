/** The activity timeline page: my own with who sees it, another member's, a hidden one, and Show older. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Item, MyTimeline, TimelineApi } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSignedIn: () => who.signedIn }));
import Screen from '../../ui/Screen';

const items: Item[] = [
  { kind: 'post', id: 'p1', title: 'Looking for a gaffer in Newark', at: '2026-12-29T10:00:00.000Z' },
  { kind: 'project', id: 'r1', title: 'Night Bus (short)', at: '2026-12-20T10:00:00.000Z' },
  { kind: 'joined', id: null, title: '', at: '2026-12-01T10:00:00.000Z' },
];
const person = { handle: 'rosa', display_name: 'Rosa Vega' };
const mine = (over: Partial<MyTimeline> = {}): MyTimeline => ({ shown: 'only_me', person, items, next: null, ...over });
function fakeApi(over: Partial<TimelineApi> = {}) {
  return {
    mine: vi.fn(async () => mine()),
    theirs: vi.fn(async () => ({ own: false, person: { handle: 'sam', display_name: 'Sam Okafor' }, items: items.slice(0, 1), next: null })),
    choose: vi.fn(async () => true),
    ...over,
  } as unknown as TimelineApi & Record<string, ReturnType<typeof vi.fn>>;
}
const show = (api: TimelineApi, handle?: string) => render(<MemoryRouter><Screen api={api} handle={handle} /></MemoryRouter>);
beforeEach(() => { who.signedIn = true; });

describe('Activity timeline', () => {
  it('shows my own timeline with links, and lets me choose who sees it', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByRole('heading', { name: 'Your activity timeline' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Looking for a gaffer in Newark' })).toHaveAttribute('href', '/posts/p1');
    expect(screen.getByRole('link', { name: 'Night Bus (short)' })).toHaveAttribute('href', '/projects/r1');
    expect(screen.getByText(/Rosa Vega joined the Collective/)).toBeInTheDocument();
    expect(screen.getByLabelText('Only you')).toBeChecked();
    await userEvent.click(screen.getByLabelText('Members of the Collective'));
    expect(api.choose).toHaveBeenCalledWith('members');
    expect(await screen.findByLabelText('Members of the Collective')).toBeChecked();
  });

  it('shows another member’s timeline without the choice', async () => {
    const api = fakeApi();
    show(api, 'sam');
    expect(await screen.findByRole('heading', { name: 'Sam Okafor’s activity timeline' })).toBeInTheDocument();
    expect(api.theirs).toHaveBeenCalledWith('sam', undefined);
    expect(screen.queryByText('Who sees your timeline')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to profile' })).toHaveAttribute('href', '/members/sam');
  });

  it('says so when a member doesn’t show theirs', async () => {
    show(fakeApi({ theirs: vi.fn(async () => 'hidden' as const) }), 'kept');
    expect(await screen.findByText('This timeline isn’t shown')).toBeInTheDocument();
  });

  it('loads older items with Show older', async () => {
    const older: Item = { kind: 'event', id: 'e1', title: 'Table read', at: '2026-11-01T10:00:00.000Z' };
    const mineFn = vi.fn(async (before?: string | null) => (before ? mine({ items: [older], next: null }) : mine({ next: 'cursor-1' })));
    const api = fakeApi({ mine: mineFn as unknown as TimelineApi['mine'] });
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(await screen.findByRole('link', { name: 'Table read' })).toHaveAttribute('href', '/events/e1');
    expect(mineFn).toHaveBeenLastCalledWith('cursor-1');
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
  });

  it('asks visitors to sign in', async () => {
    who.signedIn = false;
    show(fakeApi());
    expect(await screen.findByText('Sign in to see activity timelines')).toBeInTheDocument();
  });
});
