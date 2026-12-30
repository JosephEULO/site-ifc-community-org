/** Settings › IndieMDb: the choice, what IndieMDb would show, and publishing only at the right level. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { MyChoice, ProfileApi } from '../../client/api';

const site = vi.hoisted(() => ({ on: true }));
vi.mock('@/core/public', async (orig) => {
  const real = await orig<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: { id: 'm1' } } }), isSignedIn: () => true, isSwitchOn: (id: string) => (id === 'app_indiemdb' ? site.on : real.isSwitchOn(id)) };
});

const base: MyChoice = {
  access: 'full', published: false, show_headshots: true, show_reels: true, published_at: null, profile_public: true, url: 'https://indiemdb.example.test/people/sam',
  preview: { credits: [{ section: 'acting-credits', title: 'Night Bus', role: 'Mara', year: 2026, note: '' }], headshots: [{ picture: 'https://img.example.test/a.jpg', caption: '' }], reels: [] },
};
const fake = (start: MyChoice): ProfileApi & { saved: unknown[] } => {
  let now = start;
  const saved: unknown[] = [];
  return { saved, mine: async () => now, save: async (c) => { saved.push(c); now = { ...now, ...c }; return now; } };
};
const show = (api: ProfileApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('indiemdb_profile screen', () => {
  it('shows what IndieMDb would show, and publishes on a tap', async () => {
    const api = fake(base);
    show(api);
    expect(await screen.findByText('Night Bus (2026): Mara')).toBeInTheDocument();
    expect(screen.getByText('1 headshot')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Publish my credits on IndieMDb', { exact: false }));
    await waitFor(() => expect(api.saved).toEqual([{ published: true }]));
    expect(await screen.findByRole('link', { name: 'View my IndieMDb page' })).toHaveAttribute('href', base.url);
  });

  it('below the level, publishing is off but unpublishing still works', async () => {
    const api = fake({ ...base, access: 'view' });
    show(api);
    const box = await screen.findByLabelText('Publish my credits on IndieMDb', { exact: false });
    expect(box).toBeDisabled();
  });

  it('below the level, a member who already published can still take it down', async () => {
    const api = fake({ ...base, access: 'view', published: true });
    show(api);
    const box = await screen.findByLabelText('Publish my credits on IndieMDb', { exact: false });
    expect(box).not.toBeDisabled();
    fireEvent.click(box);
    await waitFor(() => expect(api.saved).toEqual([{ published: false }]));
  });

  it('says when the profile isn’t open to everyone', async () => {
    show(fake({ ...base, profile_public: false, published: true }));
    expect(await screen.findByRole('note')).toHaveTextContent('only members whose profile is open to everyone');
  });

  it('with the IndieMDb site switch off, says so and never calls the data service', async () => {
    site.on = false;
    const mine = vi.fn(async () => base);
    show({ mine, save: vi.fn() });
    expect(screen.getByText('IndieMDb is switched off')).toBeInTheDocument();
    expect(mine).not.toHaveBeenCalled();
    site.on = true;
  });
});
