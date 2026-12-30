/** Location library's pages: the list and its states, saving, sharing a place, the place page for its owner, a member and the team. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { LocationsApi, Place, PlaceList } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSignedIn: () => who.signedIn }));
import Screen from '../../ui/Screen';
import PlaceScreen from '../../ui/PlaceScreen';

const place = (over: Partial<Place> = {}): Place => ({
  id: 'loc-aaaaaaaaaaaa', name: 'Corner diner', kind: 'restaurant_bar', area: 'Elizabeth, NJ', description: 'Chrome counters and red booths.',
  features: ['parking', 'night_ok'], access_notes: 'Mondays after 9 PM.', permit_notes: '', status: 'live', hidden_reason: null,
  created_at: '2026-12-30T10:00:00.000Z', updated_at: '2026-12-30T10:00:00.000Z', owner: { handle: 'rosa', display_name: 'Rosa Vega' },
  mine: false, saved: false, saves: 2, ...over,
});
const listOf = (places: Place[], over: Partial<PlaceList> = {}): PlaceList => ({ places, next: null, can_hide: false, limits: { live: 50 }, ...over });
function fakeApi(over: Partial<LocationsApi> = {}) {
  return {
    list: vi.fn(async () => listOf([place()])),
    one: vi.fn(async () => ({ place: place(), can_hide: false })),
    add: vi.fn(async () => ({ ok: true as const, value: place({ id: 'loc-bbbbbbbbbbbb', mine: true }) })),
    edit: vi.fn(async () => ({ ok: true as const, value: place() })),
    archive: vi.fn(async () => true), hide: vi.fn(async () => true), save: vi.fn(async () => true),
    ...over,
  } as unknown as LocationsApi & Record<string, ReturnType<typeof vi.fn>>;
}

beforeEach(() => { who.signedIn = true; });

describe('Location library list', () => {
  it('lists places with their kind, area and what they have, and saves one', async () => {
    const api = fakeApi();
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Corner diner' })).toHaveAttribute('href', '/locations/loc-aaaaaaaaaaaa');
    expect(screen.getByText('Restaurant or bar · Elizabeth, NJ')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'What it has' })).toHaveTextContent('Night shoots OK');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.save).toHaveBeenCalledWith('loc-aaaaaaaaaaaa', true);
    expect(await screen.findByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('searches with the filters and switches to Saved', async () => {
    const api = fakeApi();
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await screen.findByRole('link', { name: 'Corner diner' });
    await userEvent.type(screen.getByRole('searchbox'), 'diner');
    await userEvent.selectOptions(screen.getByLabelText('Kind of place'), 'restaurant_bar');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.list).toHaveBeenLastCalledWith({ q: 'diner', kind: 'restaurant_bar', feature: '', view: 'all' });
    await userEvent.click(screen.getByRole('button', { name: 'Saved places' }));
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'saved' }));
  });

  it('says so when there is nothing, and when it can’t load', async () => {
    render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => listOf([])) })} /></MemoryRouter>);
    expect(await screen.findByText('No places yet')).toBeInTheDocument();
  });
  it('offers to try again when the list can’t load', async () => {
    render(<MemoryRouter><Screen api={fakeApi({ list: vi.fn(async () => null) })} /></MemoryRouter>);
    expect(await screen.findByText('The places couldn’t be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shares a place, and shows the service’s reason when it is refused', async () => {
    const api = fakeApi({ add: vi.fn(async () => ({ ok: false as const, message: 'Give the city or neighbourhood only, not a street address.' })) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Share a place' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Old mill');
    await userEvent.selectOptions(screen.getAllByLabelText('Kind of place')[0]!, 'warehouse');
    await userEvent.type(screen.getByLabelText('Area'), '10 Mill Street');
    await userEvent.click(screen.getByLabelText('Quiet for sound'));
    await userEvent.click(screen.getByRole('button', { name: 'Share this place' }));
    expect(api.add).toHaveBeenCalledWith(expect.objectContaining({ name: 'Old mill', kind: 'warehouse', area: '10 Mill Street', features: ['quiet'] }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not a street address');
  });

  it('asks visitors to sign in', () => {
    who.signedIn = false;
    render(<MemoryRouter><Screen api={fakeApi()} /></MemoryRouter>);
    expect(screen.getByText('Sign in to see the library')).toBeInTheDocument();
  });
});

describe('A place', () => {
  it('shows a member the place, a way to message its owner and Save, but no owner or team tools', async () => {
    render(<MemoryRouter><PlaceScreen api={fakeApi()} placeId="loc-aaaaaaaaaaaa" /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Corner diner' })).toBeInTheDocument();
    expect(screen.getByText('Mondays after 9 PM.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message Rosa Vega from their profile' })).toHaveAttribute('href', '/members/rosa');
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide this place' })).not.toBeInTheDocument();
  });

  it('lets its owner archive it', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ place: place({ mine: true }), can_hide: false })) });
    render(<MemoryRouter><PlaceScreen api={api} placeId="loc-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    expect(api.archive).toHaveBeenCalledWith('loc-aaaaaaaaaaaa', true);
  });

  it('lets the team hide it with a reason', async () => {
    const api = fakeApi({ one: vi.fn(async () => ({ place: place(), can_hide: true })) });
    render(<MemoryRouter><PlaceScreen api={api} placeId="loc-aaaaaaaaaaaa" /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Hide this place' }));
    await userEvent.type(screen.getByLabelText(/Why it is being hidden/), 'Private home shared without consent');
    await userEvent.click(screen.getByRole('button', { name: 'Hide it' }));
    expect(api.hide).toHaveBeenCalledWith('loc-aaaaaaaaaaaa', true, 'Private home shared without consent');
  });

  it('says so when the place isn’t there', async () => {
    render(<MemoryRouter><PlaceScreen api={fakeApi({ one: vi.fn(async () => null) })} placeId="loc-zzzzzzzzzzzz" /></MemoryRouter>);
    expect(await screen.findByText('That place isn’t here')).toBeInTheDocument();
  });
});
