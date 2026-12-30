/** Resource booking's pages: the list and its states, sharing a space, My bookings, and a space for a member, its owner and the team. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Booking, BookingApi, Resource, ResourceList } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSignedIn: () => who.signedIn }));
import Screen from '../../ui/Screen';
import ResourceScreen from '../../ui/ResourceScreen';

const resource = (over: Partial<Resource> = {}): Resource => ({
  id: 'res-aaaaaaaaaaaa', name: 'Blackbox studio', kind: 'studio', area: 'Newark, NJ', capacity: 12, description: 'Black walls.',
  house_rules: 'No food.', usually_available: 'Weekends', min_notice_hours: 24, max_hours: 6, status: 'active', hidden_reason: null,
  created_at: '2026-12-30T10:00:00.000Z', updated_at: '2026-12-30T10:00:00.000Z', owner: { handle: 'rosa', display_name: 'Rosa Vega' }, mine: false, ...over,
});
const booking = (over: Partial<Booking> = {}): Booking => ({
  id: 'rreq-aaaaaaaaaaaa', starts_at: '2027-01-09T19:00:00.000Z', ends_at: '2027-01-09T22:00:00.000Z', purpose: 'Table read', status: 'pending',
  decided_note: '', created_at: '2026-12-30T11:00:00.000Z', decided_at: null, mine: false, requester: { handle: 'sam', display_name: 'Sam Okafor' }, ...over,
});
const listOf = (resources: Resource[]): ResourceList => ({ resources, next: null, can_hide: false });
function fakeApi(over: Partial<BookingApi> = {}) {
  return {
    list: vi.fn(async () => listOf([resource()])),
    one: vi.fn(async () => ({ resource: resource(), taken: [], requests: [], can_hide: false })),
    add: vi.fn(async () => ({ ok: true as const, value: resource({ mine: true }) })),
    edit: vi.fn(async () => ({ ok: true as const, value: resource() })),
    archive: vi.fn(async () => true), hide: vi.fn(async () => true),
    book: vi.fn(async () => ({ ok: true as const, value: { id: 'rreq-bbbbbbbbbbbb' } })),
    decide: vi.fn(async () => ({ ok: true as const, value: { status: 'accepted' as const } })),
    mine: vi.fn(async () => ({ upcoming: [], past: [] })),
    ...over,
  } as unknown as BookingApi & Record<string, ReturnType<typeof vi.fn>>;
}
beforeEach(() => { who.signedIn = true; });

describe('Resource booking list', () => {
  it('says IFC takes no payments, lists spaces and filters them', async () => {
    const api = fakeApi();
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    expect(screen.getByText(/IFC takes no payments for bookings/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Blackbox studio' })).toHaveAttribute('href', '/bookings/res-aaaaaaaaaaaa');
    expect(screen.getByText(/Fits 12 people/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind of space'), 'studio');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.list).toHaveBeenLastCalledWith({ q: '', kind: 'studio', mine: false });
  });

  it('shares a space and shows a refusal', async () => {
    const api = fakeApi({ add: vi.fn(async () => ({ ok: false as const, message: 'Pick what kind of space or kit it is.' })) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Share a space' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Edit bay');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'edit_suite');
    await userEvent.type(screen.getByLabelText('Area'), 'Newark');
    await userEvent.click(screen.getByRole('button', { name: 'Share it' }));
    expect(api.add).toHaveBeenCalledWith(expect.objectContaining({ name: 'Edit bay', kind: 'edit_suite', area: 'Newark', min_notice_hours: 24, max_hours: 8 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick what kind of space or kit it is.');
  });

  it('shows My bookings and cancels one', async () => {
    const api = fakeApi({ mine: vi.fn(async () => ({ upcoming: [{ id: 'rreq-cccccccccccc', resource: { id: 'res-aaaaaaaaaaaa', name: 'Blackbox studio', kind: 'studio' as const, area: 'Newark' }, starts_at: '2027-01-09T19:00:00.000Z', ends_at: '2027-01-09T22:00:00.000Z', purpose: 'Read', status: 'accepted' as const, decided_note: '', owner: { handle: 'rosa', display_name: 'Rosa Vega' } }], past: [] })) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'My bookings' }));
    expect(await screen.findByText('Coming up')).toBeInTheDocument();
    expect(screen.getByText('Booked')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(api.decide).toHaveBeenCalledWith('rreq-cccccccccccc', 'cancel');
  });

  it('says so when there is nothing, when it can’t load, and asks visitors to sign in', async () => {
    const a = render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => listOf([])) })} /></MemoryRouter>);
    expect(await screen.findByText('Nothing to book yet')).toBeInTheDocument();
    a.unmount();
    const b = render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => null) })} /></MemoryRouter>);
    expect(await screen.findByText('This couldn’t be loaded.')).toBeInTheDocument();
    b.unmount();
    who.signedIn = false;
    render(<MemoryRouter><Screen api={fakeApi()} /></MemoryRouter>);
    expect(screen.getByText('Sign in to book a space')).toBeInTheDocument();
  });
});

describe('One space', () => {
  it('lets a member ask for a time in their own time zone', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ resource: resource(), taken: [{ starts_at: '2027-01-08T19:00:00.000Z', ends_at: '2027-01-08T21:00:00.000Z' }], requests: [], can_hide: false })) });
    render(<MemoryRouter><ResourceScreen api={api} resourceId="res-aaaaaaaaaaaa" /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Blackbox studio' })).toBeInTheDocument();
    expect(screen.getByText('Times already booked')).toBeInTheDocument();
    expect(screen.queryByText('Nothing booked yet.')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Day'), '2027-01-09');
    await userEvent.type(screen.getByLabelText('Start'), '14:00');
    await userEvent.type(screen.getByLabelText('End'), '17:00');
    await userEvent.type(screen.getByLabelText('What it’s for'), 'Table read');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.book).toHaveBeenCalledWith('res-aaaaaaaaaaaa', new Date(2027, 0, 9, 14, 0).toISOString(), new Date(2027, 0, 9, 17, 0).toISOString(), 'Table read');
  });

  it('shows the service’s reason when a time is taken', async () => {
    const api = fakeApi({ book: vi.fn(async () => ({ ok: false as const, message: 'That time is already booked. Pick another time.' })) });
    render(<MemoryRouter><ResourceScreen api={api} resourceId="res-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.type(await screen.findByLabelText('Day'), '2027-01-09');
    await userEvent.type(screen.getByLabelText('Start'), '14:00');
    await userEvent.type(screen.getByLabelText('End'), '15:00');
    await userEvent.type(screen.getByLabelText('What it’s for'), 'Read');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already booked');
  });

  it('shows its owner the requests to accept, and Pause booking', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ resource: resource({ mine: true }), taken: [], requests: [booking()], can_hide: false })) });
    render(<MemoryRouter><ResourceScreen api={api} resourceId="res-aaaaaaaaaaaa" /></MemoryRouter>);
    expect(await screen.findByText('Sam Okafor')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send request' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(api.decide).toHaveBeenCalledWith('rreq-aaaaaaaaaaaa', 'accept', undefined);
    await userEvent.click(screen.getByRole('button', { name: 'Pause booking' }));
    expect(api.edit).toHaveBeenCalledWith('res-aaaaaaaaaaaa', { status: 'paused' });
  });

  it('asks the owner why before cancelling an accepted booking', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ resource: resource({ mine: true }), taken: [], requests: [booking({ status: 'accepted' })], can_hide: false })) });
    render(<MemoryRouter><ResourceScreen api={api} resourceId="res-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel booking' }));
    await userEvent.type(screen.getByLabelText(/Why you’re cancelling/), 'Leak in the roof');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(api.decide).toHaveBeenCalledWith('rreq-aaaaaaaaaaaa', 'cancel', 'Leak in the roof');
  });

  it('lets the team hide it with a reason', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ resource: resource(), taken: [], requests: [], can_hide: true })) });
    render(<MemoryRouter><ResourceScreen api={api} resourceId="res-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Hide this space' }));
    await userEvent.type(screen.getByLabelText(/Why it is being hidden/), 'Asks for a wire deposit');
    await userEvent.click(screen.getByRole('button', { name: 'Hide it' }));
    expect(api.hide).toHaveBeenCalledWith('res-aaaaaaaaaaaa', true, 'Asks for a wire deposit');
  });
});
