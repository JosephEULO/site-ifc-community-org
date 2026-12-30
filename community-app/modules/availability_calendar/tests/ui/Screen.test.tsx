/** availability_calendar's page: the member's dates, adding a range, the data service's refusal, and the date search. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { AvailabilityApi, Range } from '../../client/api';

vi.mock('@/core/public', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/public')>();
  return {
    ...real,
    useViewer: () => ({ viewer: { member: true, signedIn: true } }),
    isSignedIn: () => true,
    useLevel: (rule: { tiers?: string[] }) => (rule.tiers?.includes('talent') ? 'full' : (globalThis as { __canSearch?: boolean }).__canSearch ? 'full' : 'locked'),
  };
});

const saved: Range[] = [{ starts_on: '2030-05-01', ends_on: '2030-05-04', state: 'available', note: 'Short film' }];
const fake = (over: Partial<AvailabilityApi> = {}): AvailabilityApi => ({
  mine: async () => saved,
  save: async (ranges) => ({ ok: true, ranges }),
  summary: async () => null,
  search: async () => ({ ok: true, people: [{ profile_id: 'p1', handle: 'rosa', display_name: 'Rosa Vega', headline: 'Gaffer' }] }),
  ...over,
});
const show = (api: AvailabilityApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('availability_calendar screen', () => {
  it('lists the member’s saved dates', async () => {
    show(fake());
    expect(screen.getByRole('heading', { name: 'Availability' })).toBeInTheDocument();
    expect(await screen.findByText('Short film')).toBeInTheDocument();
    expect(screen.getAllByText('Available').length).toBeGreaterThan(0);
  });

  it('adds a range and shows what the data service saved', async () => {
    const save = vi.fn(async (ranges: Range[]) => ({ ok: true as const, ranges }));
    show(fake({ save }));
    await screen.findByText('Short film');
    fireEvent.change(screen.getAllByLabelText('From')[0]!, { target: { value: '2030-06-01' } });
    fireEvent.click(screen.getByLabelText('Booked'));
    fireEvent.click(screen.getByRole('button', { name: 'Add these dates' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
    expect(save).toHaveBeenCalledWith([...saved, { starts_on: '2030-06-01', ends_on: '2030-06-01', state: 'booked', note: '' }]);
  });

  it('shows the data service’s refusal in plain words', async () => {
    show(fake({ save: async () => ({ ok: false, errors: ['Each range starts before it ends.'] }) }));
    await screen.findByText('Short film');
    fireEvent.click(screen.getByRole('button', { name: /Remove/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Each range starts before it ends.');
  });

  it('hides the date search below Creator and shows it to Creator and Studio', async () => {
    (globalThis as { __canSearch?: boolean }).__canSearch = false;
    const { unmount } = show(fake());
    await screen.findByText('Short film');
    expect(screen.queryByRole('heading', { name: 'Find people free on your dates' })).toBeNull();
    unmount();
    (globalThis as { __canSearch?: boolean }).__canSearch = true;
    show(fake());
    await screen.findByText('Short film');
    fireEvent.change(screen.getAllByLabelText('From')[1]!, { target: { value: '2030-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('link', { name: 'Rosa Vega' })).toHaveAttribute('href', '/members/rosa');
  });
});
