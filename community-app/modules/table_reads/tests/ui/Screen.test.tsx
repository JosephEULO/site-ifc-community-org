/** table_reads's pages: the list, a reader asking for a character, the host confirming, sides only when sent. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import ReadScreen from '../../ui/ReadScreen';
import type { Detail, TableReadsApi } from '../../client/api';

vi.mock('@/core/public', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: true, signedIn: true } }), isSignedIn: () => true };
});

const event = { id: 'ev-1', title: 'Monday Night Reads', starts_at: '2030-05-01T23:00:00Z', ends_at: null, location: 'Newark', online: true, status: 'scheduled' };
const host = { id: 'h1', handle: 'maya', display_name: 'Maya Okafor' };
const detail = (over: Partial<Detail> = {}): Detail => ({
  event,
  read: { script_title: 'Ferry at Dawn', about: 'A two-hander.', host, sides: null, sides_link: null, sides_shared: true },
  roles: [{ id: 'r1', name: 'Ana', about: 'Ferry captain', seats: 1, readers: [], mine: null }],
  can_edit: false, reading: false, ...over,
});
const fake = (over: Partial<TableReadsApi> = {}): TableReadsApi => ({
  list: async () => ({ reads: [{ id: 'ev-1', title: 'Monday Night Reads', starts_at: event.starts_at, online: true, location: '', script_title: 'Ferry at Dawn', host_name: 'Maya Okafor', host_handle: 'maya', roles: 2, seats: 3, filled: 1, open: 2 }], my_events: [{ id: 'ev-2', title: 'My shoot', starts_at: event.starts_at }] }),
  one: async () => detail(),
  save: async () => ({ ok: true, detail: detail() }),
  remove: async () => true,
  signup: async () => ({ ok: true, detail: detail() }),
  decide: async () => ({ ok: true, detail: detail() }),
  ...over,
});
const showRead = (api: TableReadsApi) => render(<MemoryRouter><ReadScreen api={api} eventId="ev-1" /></MemoryRouter>);

describe('table_reads list', () => {
  it('lists upcoming table reads and the member’s own events to host', async () => {
    render(<MemoryRouter><Screen api={fake()} /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Ferry at Dawn' })).toHaveAttribute('href', '/table-reads/ev-1');
    expect(screen.getByText('2 readers still needed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make it a table read' })).toHaveAttribute('href', '/table-reads/ev-2');
  });
});

describe('table_reads one read', () => {
  it('lets a member ask for a character with a note, and keeps the sides private', async () => {
    const signup = vi.fn(async () => ({ ok: true as const, detail: detail({ roles: [{ id: 'r1', name: 'Ana', about: '', seats: 1, readers: [], mine: 'asked' }] }) }));
    showRead(fake({ signup }));
    expect(await screen.findByRole('heading', { name: 'Ferry at Dawn' })).toBeInTheDocument();
    expect(screen.getByText('The sides go to confirmed readers.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('A note for the host (optional)'), { target: { value: 'I did this play in school' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask to read' }));
    expect(await screen.findByText('You asked to read this. The host will confirm.')).toBeInTheDocument();
    expect(signup).toHaveBeenCalledWith('ev-1', 'r1', { note: 'I did this play in school' });
  });

  it('shows the sides to a confirmed reader', async () => {
    showRead(fake({ one: async () => detail({ reading: true, read: { script_title: 'Ferry at Dawn', about: '', host, sides: 'INT. FERRY - DAWN', sides_link: null, sides_shared: true } }) }));
    expect(await screen.findByText('INT. FERRY - DAWN')).toBeInTheDocument();
  });

  it('lets the host confirm an ask and shows the data service’s refusal', async () => {
    const asks = [{ id: 'm1', handle: 'rosa', display_name: 'Rosa Vega', note: 'Hi' }];
    const decide = vi.fn(async () => ({ ok: false as const, errors: ['Ana already has a reader. Allow more readers for this character first.'] }));
    showRead(fake({ one: async () => detail({ can_edit: true, roles: [{ id: 'r1', name: 'Ana', about: '', seats: 1, readers: [], mine: null, asks }] }), decide }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ana already has a reader');
    expect(decide).toHaveBeenCalledWith('ev-1', 'r1', 'm1', 'confirm');
  });

  it('offers the host a form to make their event a table read', async () => {
    const save = vi.fn(async () => ({ ok: true as const, detail: detail({ can_edit: true }) }));
    showRead(fake({ one: async () => ({ event, read: null, can_edit: true }), save }));
    fireEvent.change(await screen.findByLabelText('Script title'), { target: { value: 'Ferry at Dawn' } });
    fireEvent.change(screen.getByLabelText('Character'), { target: { value: 'Ana' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Ferry at Dawn' })).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith('ev-1', { script_title: 'Ferry at Dawn', about: '', sides: '', sides_link: '', roles: [{ name: 'Ana', about: '', seats: 1 }] });
  });
});
