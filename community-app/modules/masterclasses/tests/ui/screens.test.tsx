/** masterclasses' pages: upcoming with Sign up, past with the recording or its lock, the guest page for visitors, and Manage for the team only. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const env = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => env.signedIn,
}));
import MasterclassesScreen from '../../ui/MasterclassesScreen';
import ManageScreen, { type ManageApi } from '../../ui/ManageScreen';
import type { Masterclass } from '../../client/api';

const base: Masterclass = {
  eventId: 'e1', title: 'Directing actors', summary: 'Getting real performances.', startsAt: '2027-01-10T18:00:00Z', endsAt: null, online: true,
  location: '', status: 'scheduled', plusOnly: false, ended: false, instructor: { name: 'Mara Okafor', handle: 'mara', bio: '' }, recording: null, recordingLocked: false,
};
const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => { env.signedIn = true; });

describe('masterclasses screens', () => {
  it('gives a signed-out visitor Request an invite and Sign in, and never asks for the list', () => {
    env.signedIn = false;
    const load = vi.fn();
    wrap(<MasterclassesScreen load={load} />);
    expect(screen.getByText('Masterclasses are for members')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });

  it('shows upcoming masterclasses with their instructor and Sign up, and past ones with the recording', async () => {
    const past = { ...base, eventId: 'e0', title: 'Sound on a budget', ended: true, recording: 'https://vimeo.com/1', instructor: { name: 'Guest Expert', handle: null, bio: '' } };
    wrap(<MasterclassesScreen load={() => ok({ upcoming: [base], past: [past] })} />);
    expect(await screen.findByRole('heading', { name: 'Directing actors' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mara Okafor' })).toHaveAttribute('href', '/members/mara');
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/events/e1');
    expect(screen.getByTestId('recording')).toHaveAttribute('href', 'https://vimeo.com/1');
    expect(screen.getByText(/With Guest Expert/)).toBeInTheDocument();
  });

  it('says when a recording needs Collective+ Emerging', async () => {
    wrap(<MasterclassesScreen load={() => ok({ upcoming: [], past: [{ ...base, ended: true, plusOnly: true, recordingLocked: true }] })} />);
    expect(await screen.findByTestId('locked')).toHaveTextContent('Collective+ Emerging');
    expect(screen.getByText('No masterclasses coming up yet')).toBeInTheDocument();
  });

  it('keeps Manage for the team', () => {
    const api = { listEvents: vi.fn() } as unknown as ManageApi;
    wrap(<ManageScreen api={api} />);
    expect(screen.getByText('Only moderators and the Super Admin can manage masterclasses.')).toBeInTheDocument();
    expect(api.listEvents).not.toHaveBeenCalled();
  });
});
