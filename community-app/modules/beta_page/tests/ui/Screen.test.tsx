/** The pilot program page: phases and what testing earns from the data service; guests get Request an invite (never a sign-up form), members get Pilot HQ. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { PilotInfo } from '../../client/api';

const env = vi.hoisted(() => ({ signedIn: false, switches: {} as Record<string, boolean> }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => env.signedIn,
  isSwitchOn: (id: string) => Boolean(env.switches[id]),
}));
import Screen from '../../ui/Screen';

const INFO: PilotInfo = {
  phases: [
    { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
    { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
    { id: 'tablet', device: 'tablet', starts_on: '2027-03-15', ends_on: '2027-04-04' },
    { id: 'release_candidate', device: null, starts_on: '2027-04-05', ends_on: '2027-04-18' },
  ],
  current_phase: null, founding_cutoff: '2027-01-01T05:00:00.000Z',
  points: { bug_minor: 5, bug_major: 10, bug_critical: 20, helpful: 3, bug_duplicate: 1, fix_checked: 2, idea_accepted: 5, idea_shipped: 5, to_test_done: 2, to_test_untested: 2, phase_complete: 10 },
  boosts: { phase_focus: 2, bug_bash: 2, release_candidate: 2, streak: 1.5 }, to_test_daily_cap: 20,
  steps: { points: [25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700], base: { founding: 12, pilot: 6 }, caps: { founding: 18, pilot: 12 }, bonus_every: 100, max_bonus: 4 },
};
const show = (load = async () => INFO as PilotInfo | null) => render(<MemoryRouter><Screen load={load} /></MemoryRouter>);

beforeEach(() => { env.signedIn = false; env.switches = {}; });

describe('pilot program page', () => {
  it('shows the phases, what testing earns and the steps', async () => {
    show();
    expect(screen.getByRole('heading', { name: 'Help us build the Collective' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Desktop' })).toBeInTheDocument();
    expect(screen.getByText(/January 1, 2027 to January 31, 2027/)).toBeInTheDocument();
    expect(screen.getByText('A confirmed bug: 5, 10 or 20 points (minor, major, critical or security)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Founding Members: 12 steps, up to 18 months' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pilot Members: 6 steps, up to 12 months' })).toBeInTheDocument();
    expect(screen.getByText('Membership is always free. Collective+ is optional, and the months you earn are free.')).toBeInTheDocument();
  });

  it('a guest gets Request an invite, which goes where every guest link goes, and no sign-up form', async () => {
    show();
    await screen.findByRole('heading', { name: 'Desktop' });
    for (const link of screen.getAllByRole('link', { name: 'Request an invite' })) expect(link).toHaveAttribute('href', '/join');
    expect(screen.getAllByText('Joining is by invitation while the pilot runs.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('the invitation line sits under the two buttons, not beside them (desktop layout, Dec 30)', async () => {
    show();
    const request = (await screen.findAllByRole('link', { name: 'Request an invite' }))[0]!;
    const buttons = request.parentElement!;
    const line = screen.getByText('Joining is by invitation while the pilot runs.');
    expect(line.parentElement).toBe(buttons.parentElement);
    expect(buttons.nextElementSibling).toBe(line);
    expect(buttons.parentElement!.className).not.toMatch(/flex-wrap/);
  });

  it('a member gets Pilot HQ when it is on, else Report a bug', async () => {
    env.signedIn = true;
    env.switches = { beta_hq: true };
    const { unmount } = show();
    expect((await screen.findAllByRole('link', { name: 'Open Pilot HQ' }))[0]).toHaveAttribute('href', '/beta-hq');
    expect(screen.queryByRole('link', { name: 'Request an invite' })).not.toBeInTheDocument();
    unmount();
    env.switches = {};
    show();
    expect((await screen.findAllByRole('link', { name: 'Report a bug' }))[0]).toHaveAttribute('href', '/report-bug');
  });

  it('says so when it can’t load', async () => {
    show(async () => null);
    expect(await screen.findByRole('alert')).toHaveTextContent('This page couldn’t be loaded.');
  });
});
