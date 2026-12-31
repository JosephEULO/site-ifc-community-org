/** The Pilot desk's page: only for the Super Admin; confirming a report with its level; naming, giving the month and taking a name back; bug bashes; approving months; a refused change shows the data service's words. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Bug, BugBash, Desk, DeskApi } from '../../client/api';

const who = vi.hoisted(() => ({ superAdmin: true }));
vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()), isSuperAdmin: () => who.superAdmin }));
import Screen, { nextWeekend, rewardName } from '../../ui/Screen';

const desk = (over: Partial<Desk> = {}): Desk => ({
  rewards_on: true,
  phases: [
    { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31', tester: null,
      candidates: [{ profile_id: 'p-ann', name: 'Sample Ann', handle: 'ann', points: 42 }, { profile_id: 'p-ben', name: 'Sample Ben', handle: 'ben', points: 30 }] },
    { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14',
      tester: { profile_id: 'p-cat', name: 'Sample Cat', handle: 'cat', note: 'Found the menu bug', named_at: '2027-02-20T10:00:00Z', month: null }, candidates: [] },
  ],
  pending: [{ id: 'r-1', profile_id: 'p-dee', name: 'Sample Dee', level: 'step_3', path: 'talent', months: 1, track: 'founding', created_at: '2027-01-10T10:00:00Z' }],
  ...over,
});
const bug: Bug = { id: 'b-1', reporter_name: 'Sample Eve', what_happened: 'The Rooms tab is blank', where_seen: '/spaces', device: 'iPhone 15', steps: 'Open Rooms', severity: 'blocks_me', triage: null, confirmed_level: null, created_at: '2027-01-05T10:00:00Z' };
const bash: BugBash = { id: 'bb-1', label: 'January bash', starts_at: '2099-01-09T05:00:00Z', ends_at: '2099-01-11T05:00:00Z', cancelled_at: null };
function fakeApi(over: Partial<DeskApi> = {}) {
  const ok = async () => ({ ok: true });
  return {
    desk: vi.fn(async () => desk()), reports: vi.fn(async () => [bug]), bugBashes: vi.fn(async () => [bash]),
    name: vi.fn(ok), clear: vi.fn(ok), giveMonth: vi.fn(ok), triage: vi.fn(ok), addBugBash: vi.fn(ok), cancelBugBash: vi.fn(ok), decide: vi.fn(ok),
    ...over,
  } as unknown as DeskApi & Record<keyof DeskApi, ReturnType<typeof vi.fn>>;
}
const show = (api: DeskApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

beforeEach(() => { who.superAdmin = true; });

describe('Pilot desk', () => {
  it('is only for the Super Admin', () => {
    who.superAdmin = false;
    const api = fakeApi();
    show(api);
    expect(screen.getByRole('heading', { name: 'For the Super Admin' })).toBeInTheDocument();
    expect(api.desk).not.toHaveBeenCalled();
  });

  it('confirms a report with the level the team sets and the helpful tick', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByText('The Rooms tab is blank')).toBeInTheDocument();
    const level = screen.getByLabelText('How serious');
    expect(level).toHaveValue('major');
    await userEvent.selectOptions(level, 'critical');
    await userEvent.click(screen.getByLabelText('Clear steps, screenshot or video (+3)'));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(api.triage).toHaveBeenCalledWith('b-1', 'confirmed', 'critical', true);
    expect(await screen.findByRole('status')).toHaveTextContent('Confirmed.');
  });

  it('names a Tester of the Phase, gives a missing month and takes a name back', async () => {
    const api = fakeApi();
    show(api);
    const section = await screen.findByRole('region', { name: 'Tester of the Phase' });
    await userEvent.selectOptions(within(section).getByLabelText('Choose from the top testers in this phase'), 'p-ben');
    await userEvent.type(within(section).getByLabelText('Why (optional)'), 'Steady all month');
    await userEvent.click(within(section).getByRole('button', { name: 'Name Tester of the Phase' }));
    expect(api.name).toHaveBeenCalledWith('desktop', 'p-ben', 'Steady all month');
    expect(within(section).getByText('No month given yet.')).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Give the month' }));
    expect(api.giveMonth).toHaveBeenCalledWith('mobile');
    await userEvent.click(within(section).getByRole('button', { name: 'Take the name back' }));
    expect(api.clear).toHaveBeenCalledWith('mobile');
  });

  it('says a name waits for rewards while they are off, and shows no months', async () => {
    show(fakeApi({ desk: vi.fn(async () => desk({ rewards_on: false, pending: [] })) }));
    expect(await screen.findByText(/so a name is saved without a month for now/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Give the month' })).not.toBeInTheDocument();
    expect(screen.getByText('Collective+ rewards are off, so no months are given yet.')).toBeInTheDocument();
  });

  it('announces and calls off bug bashes', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByText(/January bash/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Call it off' }));
    expect(api.cancelBugBash).toHaveBeenCalledWith('bb-1');
    await userEvent.click(screen.getByRole('button', { name: 'Announce bug bash' }));
    expect(api.addBugBash).toHaveBeenCalledTimes(1);
    const [starts, ends] = api.addBugBash.mock.calls[0] as [string, string];
    expect(Date.parse(ends) - Date.parse(starts)).toBeGreaterThanOrEqual(47 * 3600000);
  });

  it('approves and declines months, and shows a refusal in the data service’s words', async () => {
    const api = fakeApi({ decide: vi.fn(async (_id: string, d: string) => (d === 'approve' ? { ok: true } : { ok: false, error: 'That reward was already decided.' })) });
    show(api);
    const months = await screen.findByRole('region', { name: 'Months waiting for approval' });
    expect(within(months).getByText(/Sample Dee: Step 3, 1 month/)).toBeInTheDocument();
    await userEvent.click(within(months).getByRole('button', { name: 'Approve' }));
    expect(api.decide).toHaveBeenCalledWith('r-1', 'approve');
    await userEvent.click(within(months).getByRole('button', { name: 'Decline' }));
    expect(await screen.findByRole('status')).toHaveTextContent('That reward was already decided.');
  });

  it('names months and picks the coming weekend', () => {
    const t = (k: string, o?: Record<string, unknown>) => `${k}${o ? JSON.stringify(o) : ''}`;
    expect(rewardName(t, 'bonus_2')).toBe('reward.bonus{"n":2}');
    expect(rewardName(t, 'tester_of_phase')).toBe('reward.tester_of_phase');
    expect(rewardName(t, 'founding_builder')).toBe('reward.other');
    const w = nextWeekend(new Date(2027, 0, 6, 15)); // a Wednesday
    expect(w).toEqual({ starts: '2027-01-09T00:00', ends: '2027-01-11T00:00' });
    expect(nextWeekend(new Date(2027, 0, 9, 15)).starts).toBe('2027-01-16T00:00'); // on a Saturday: the next one
  });
});
