/** Gear exchange's pages: the list and its states, listing gear, My requests, and an item for a member, its owner and the team. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { GearApi, GearRequest, Item, ItemList } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSignedIn: () => who.signedIn }));
import Screen from '../../ui/Screen';
import ItemScreen from '../../ui/ItemScreen';

const item = (over: Partial<Item> = {}): Item => ({
  id: 'gear-aaaaaaaaaaaa', title: 'Aputure 300d', category: 'lighting', offer: 'lend', condition: 'good', area: 'Elizabeth, NJ',
  description: 'Bowens mount.', swap_wanted: '', status: 'available', lent_until: null, hidden_reason: null,
  created_at: '2026-12-30T10:00:00.000Z', updated_at: '2026-12-30T10:00:00.000Z', owner: { handle: 'rosa', display_name: 'Rosa Vega' }, mine: false, ...over,
});
const request = (over: Partial<GearRequest> = {}): GearRequest => ({
  id: 'greq-aaaaaaaaaaaa', message: 'For my short', wanted_from: '2027-01-09', wanted_to: '2027-01-11', status: 'pending',
  created_at: '2026-12-30T11:00:00.000Z', decided_at: null, mine: false, requester: { handle: 'sam', display_name: 'Sam Okafor' }, ...over,
});
const listOf = (items: Item[]): ItemList => ({ items, next: null, can_hide: false });
function fakeApi(over: Partial<GearApi> = {}) {
  return {
    list: vi.fn(async () => listOf([item()])),
    one: vi.fn(async () => ({ item: item(), requests: [], can_hide: false })),
    add: vi.fn(async () => ({ ok: true as const, value: item({ id: 'gear-bbbbbbbbbbbb', mine: true }) })),
    edit: vi.fn(async () => ({ ok: true as const, value: item() })),
    archive: vi.fn(async () => true), hide: vi.fn(async () => true),
    ask: vi.fn(async () => ({ ok: true as const, value: { id: 'greq-cccccccccccc' } })),
    decide: vi.fn(async () => true),
    mine: vi.fn(async () => []),
    ...over,
  } as unknown as GearApi & Record<string, ReturnType<typeof vi.fn>>;
}
beforeEach(() => { who.signedIn = true; });

describe('Gear exchange list', () => {
  it('says no money changes hands, lists gear and filters it', async () => {
    const api = fakeApi();
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    expect(screen.getByText(/No money changes hands through IFC/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Aputure 300d' })).toHaveAttribute('href', '/gear/gear-aaaaaaaaaaaa');
    expect(screen.getByText('To borrow')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind of gear'), 'lighting');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.list).toHaveBeenLastCalledWith({ q: '', category: 'lighting', offer: '', mine: false });
  });

  it('shows My gear and My requests, and cancels an open request', async () => {
    const api = fakeApi({ mine: vi.fn(async () => [{ id: 'greq-dddddddddddd', item: { id: 'gear-aaaaaaaaaaaa', title: 'Zoom H5', offer: 'lend' as const }, message: 'Hi', wanted_from: null, wanted_to: null, status: 'pending' as const, created_at: '', decided_at: null, owner: { handle: 'rosa', display_name: 'Rosa Vega' } }]) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'My gear' }));
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ mine: true }));
    await userEvent.click(screen.getByRole('button', { name: 'My requests' }));
    expect(await screen.findByText('From Rosa Vega')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(api.decide).toHaveBeenCalledWith('greq-dddddddddddd', 'cancel');
  });

  it('lists gear, asking what to swap it for only for a swap, and shows a refusal', async () => {
    const api = fakeApi({ add: vi.fn(async () => ({ ok: false as const, message: 'Pick what kind of gear it is.' })) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'List gear' }));
    expect(screen.queryByLabelText('What you’d swap it for')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What it is'), 'Zoom H5');
    await userEvent.selectOptions(screen.getAllByLabelText('Lend, give or swap')[0]!, 'swap');
    expect(screen.getByLabelText('What you’d swap it for')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getAllByLabelText('Kind of gear')[0]!, 'audio');
    await userEvent.selectOptions(screen.getByLabelText('Condition'), 'good');
    await userEvent.type(screen.getByLabelText('Pick-up area'), 'Newark');
    await userEvent.click(screen.getByRole('button', { name: 'List it' }));
    expect(api.add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Zoom H5', offer: 'swap', category: 'audio', condition: 'good', area: 'Newark' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick what kind of gear it is.');
  });

  it('says so when there is nothing, when it can’t load, and asks visitors to sign in', async () => {
    const { unmount } = render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => listOf([])) })} /></MemoryRouter>);
    expect(await screen.findByText('No gear yet')).toBeInTheDocument();
    unmount();
    const r2 = render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => null) })} /></MemoryRouter>);
    expect(await screen.findByText('The gear couldn’t be loaded.')).toBeInTheDocument();
    r2.unmount();
    who.signedIn = false;
    render(<MemoryRouter><Screen api={fakeApi()} /></MemoryRouter>);
    expect(screen.getByText('Sign in to see the gear')).toBeInTheDocument();
  });
});

describe('One piece of gear', () => {
  it('lets a member ask to borrow it with the days they need', async () => {
    const api = fakeApi();
    render(<MemoryRouter><ItemScreen api={api} itemId="gear-aaaaaaaaaaaa" /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Aputure 300d' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message Rosa Vega from their profile' })).toHaveAttribute('href', '/members/rosa');
    await userEvent.type(screen.getByLabelText('First day'), '2027-01-09');
    await userEvent.type(screen.getByLabelText('Last day'), '2027-01-11');
    await userEvent.type(screen.getByLabelText('Message (what it’s for)'), 'For my short');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.ask).toHaveBeenCalledWith('gear-aaaaaaaaaaaa', 'For my short', '2027-01-09', '2027-01-11');
    expect(screen.queryByRole('button', { name: 'Hide this gear' })).not.toBeInTheDocument();
  });

  it('shows its owner the requests to accept or decline, and Mark returned once lent', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ item: item({ mine: true }), requests: [request()], can_hide: false })) });
    render(<MemoryRouter><ItemScreen api={api} itemId="gear-aaaaaaaaaaaa" /></MemoryRouter>);
    expect(await screen.findByText('Sam Okafor')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(api.decide).toHaveBeenCalledWith('greq-aaaaaaaaaaaa', 'accept');
    expect(screen.queryByRole('button', { name: 'Send request' })).not.toBeInTheDocument();
  });

  it('offers Mark returned on a loan that is out', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ item: item({ mine: true, status: 'lent', lent_until: '2027-01-11' }), requests: [request({ status: 'accepted' })], can_hide: false })) });
    render(<MemoryRouter><ItemScreen api={api} itemId="gear-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Mark returned' }));
    expect(api.decide).toHaveBeenCalledWith('greq-aaaaaaaaaaaa', 'returned');
  });

  it('lets the team hide it with a reason', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ item: item(), requests: [], can_hide: true })) });
    render(<MemoryRouter><ItemScreen api={api} itemId="gear-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Hide this gear' }));
    await userEvent.type(screen.getByLabelText(/Why it is being hidden/), 'Asks for payment');
    await userEvent.click(screen.getByRole('button', { name: 'Hide it' }));
    expect(api.hide).toHaveBeenCalledWith('gear-aaaaaaaaaaaa', true, 'Asks for payment');
  });
});
