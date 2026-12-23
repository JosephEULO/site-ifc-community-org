/** Film Resources' page: listings with their place and contact, the kind chips, adding one and what a refusal says. */
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Screen from '../../ui/Screen';
import type { Api, Listing } from '../../client/api';

const row = (o: Partial<Listing>): Listing => ({ id: 'a', kind: 'location', title: 'Corner diner', details: 'Nights only.', price: '$200 a day', link: '', reach: 'city', place: 'Newark, NJ', deadline: '', status: 'approved', mine: false, owner: { id: 'x', handle: 'dana', name: 'Dana' }, near: 2, ...o });
const make = (o: Partial<Api> = {}): Api => ({
  all: async () => [row({}), row({ id: 'b', kind: 'festival', title: 'Open festival', reach: 'everyone', place: '', price: '', deadline: '2027-03-01', owner: null, link: 'https://example.test/fest', near: 0 })],
  mine: async () => [], team: async () => [], save: async () => ({ ok: true, status: 'pending' }), setStatus: async () => ({ ok: true }), remove: async () => ({ ok: true }), ...o,
});
const show = (api: Api) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('film_resources screen', () => {
  it('lists what is there, with a contact or a website, and filters by kind', async () => {
    show(make());
    expect(screen.getByRole('heading', { level: 1, name: 'Film Resources' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Corner diner' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact Dana' })).toHaveAttribute('href', '/members/dana');
    expect(screen.getByText('By March 1, 2027')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Website/ })).toHaveAttribute('rel', expect.stringContaining('noopener'));
    await userEvent.click(within(screen.getByRole('group', { name: 'Kinds of listing' })).getByRole('button', { name: 'Festivals and deadlines' }));
    expect(screen.queryByRole('heading', { name: 'Corner diner' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve|Archive|Edit/ })).not.toBeInTheDocument();
  });

  it('adds a listing, which waits for the team; a refusal shows in plain words', async () => {
    const save = vi.fn<Api['save']>().mockResolvedValueOnce({ ok: false, errors: ['Give the city, not the street address.'] }).mockResolvedValueOnce({ ok: true, status: 'pending' });
    show(make({ save }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a listing' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Loft');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not the street address');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Your listing is in. The team will look at it soon.')).toBeInTheDocument();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Loft', kind: 'location', reach: 'city' }), undefined);
  });

  it('a member can change or archive their own; a list that can’t load says so', async () => {
    const { unmount } = show(make({ all: async () => [row({ mine: true })] }));
    expect(await screen.findByRole('button', { name: 'Edit Corner diner' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive Corner diner' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve|Delete/ })).not.toBeInTheDocument();
    unmount();
    show(make({ all: async () => null }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t work.');
  });
});
