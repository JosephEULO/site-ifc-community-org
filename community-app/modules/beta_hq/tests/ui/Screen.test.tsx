/** Pilot HQ › My scorecard: points and step, the months they're worth, the multiplier now, the phase and To test progress; before the pilot starts; guests; a failed load; /beta-hq's opening tab. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { HqApi, PilotMe, Standing } from '../../client/api';

const env = vi.hoisted(() => ({ signedIn: true, switches: {} as Record<string, boolean> }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => env.signedIn,
  isSwitchOn: (id: string) => Boolean(env.switches[id]),
}));
import Screen from '../../ui/Screen';
import Hub from '../../ui/Hub';

const POINTS = [25, 60, 100, 150, 200, 260];
const standing = (points: number): Standing => {
  const steps = [...POINTS.map((p, i) => ({ step: i + 1, kind: 'step' as const, points: p })), ...[360, 460, 560, 660].map((p, i) => ({ step: 7 + i, kind: 'bonus' as const, points: p }))]
    .map((s) => ({ ...s, months: 1, reached: points >= s.points }));
  const reached = steps.filter((s) => s.reached).length;
  const next = steps.find((s) => !s.reached) ?? null;
  return { stage: 'pilot', base_steps: 6, cap: 12, steps, step: reached, next_step: next?.step ?? null, next_kind: next?.kind ?? null, next_points: next?.points ?? null, to_next: next ? next.points - points : 0, months: reached };
};
const me = (over: Partial<PilotMe> = {}): PilotMe => ({
  stage: 'pilot', points_on: true, points: 110, standing: standing(110),
  boost_now: { phase: { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' }, bug_bash: false, streak: false },
  phase: { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
  next_phase: { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
  ...over,
});
const api = (m: PilotMe | null = me()): HqApi => ({
  me: vi.fn(async () => m),
  progress: vi.fn(async () => ({ phase: { id: 'desktop' as const, device: 'desktop' as const }, total: 13, done: { desktop: 5, tablet: 0, mobile: 0 } })),
});
const show = (a: HqApi) => render(<MemoryRouter><Screen api={a} /></MemoryRouter>);

beforeEach(() => { env.signedIn = true; env.switches = { beta_to_test: true, beta_page: true }; });

describe('My scorecard', () => {
  it('shows points, the step and what the steps are worth', async () => {
    show(api());
    expect(await screen.findByTestId('pilot-points')).toHaveTextContent('110');
    expect(screen.getByText('Pilot Member: up to 12 free months')).toBeInTheDocument();
    expect(screen.getByText('Step 3 of 6')).toBeInTheDocument();
    expect(screen.getByText('40 more points to step 4')).toBeInTheDocument();
    expect(screen.getByText('Your steps are worth 3 free months of Collective+.')).toBeInTheDocument();
    expect(screen.getByText('Bonus step 7: 360 points')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '110');
  });

  it('shows the multiplier in effect, the phase and To test progress', async () => {
    show(api());
    expect(await screen.findByText('×2 for testing on a computer in the Desktop phase')).toBeInTheDocument();
    expect(screen.getByText('5 of 13 To test items done on a computer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open To test' })).toHaveAttribute('href', '/beta-hq/to-test');
    expect(screen.getByRole('link', { name: 'How Pilot points work' })).toHaveAttribute('href', '/beta');
  });

  it('before the pilot starts: no points yet, the start date instead', async () => {
    show(api(me({ points_on: false, points: null, boost_now: null, phase: null, next_phase: { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' }, standing: standing(0) })));
    expect(await screen.findByText(/Pilot points start counting when the pilot begins on Jan 1/)).toBeInTheDocument();
    expect(screen.queryByTestId('pilot-points')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Multiplier right now' })).not.toBeInTheDocument();
    expect(screen.getByText('Each step is worth one free month of Collective+.')).toBeInTheDocument();
  });

  it('hides the To test tab and progress while To test is off', async () => {
    env.switches = {};
    const a = api();
    show(a);
    await screen.findByTestId('pilot-points');
    expect(screen.queryByRole('link', { name: 'To test' })).not.toBeInTheDocument();
    expect(a.progress).not.toHaveBeenCalled();
  });

  it('a failed load can be tried again', async () => {
    show(api(null));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('a guest is asked to sign in', () => {
    env.signedIn = false;
    show(api());
    expect(screen.getByRole('heading', { name: 'Sign in to see your scorecard' })).toBeInTheDocument();
  });

  it('/beta-hq opens To test when it is on', () => {
    const at = (path: string) => render(<MemoryRouter initialEntries={['/beta-hq']}><Routes><Route path="/beta-hq" element={<Hub />} /><Route path={path} element={<p>landed</p>} /></Routes></MemoryRouter>);
    at('/beta-hq/to-test');
    expect(screen.getByText('landed')).toBeInTheDocument();
  });
});
