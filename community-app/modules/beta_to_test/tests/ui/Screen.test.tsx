/** Pilot HQ › To test's page: the phase and device pickers, answers with their points, a note for a problem, a failed save, guests and the Super Admin's tools. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ToTestApi, ToTestList } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true, superAdmin: false, comments: false }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => who.signedIn,
  isSuperAdmin: () => who.superAdmin,
  isSwitchOn: (id: string) => (id === 'beta_to_test_comments' ? who.comments : false),
}));
import Screen, { startingDevice } from '../../ui/Screen';

const list = (over: Partial<ToTestList> = {}): ToTestList => ({
  phase: { id: 'desktop', device: 'desktop', starts_on: '2020-01-01', ends_on: '2099-01-31', now: true },
  phases: [
    { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
    { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
  ],
  points_on: true, daily_cap: 20, used_today: 6, done: { desktop: 1, tablet: 0, mobile: 0 }, total: 2, can_edit: false,
  items: [
    { id: 'desktop-post', position: 10, title: 'Post on Home', steps: 'Write a short post.', link: '/', retired: false, mine: { desktop: { answer: 'works', note: '', answered_at: '' } }, testers: 3, untested_on: ['tablet'] },
    { id: 'desktop-rooms', position: 20, title: 'Join a Room', steps: 'Open Rooms.', link: '/spaces', retired: false, mine: {}, testers: 0, untested_on: ['desktop', 'tablet', 'mobile'] },
  ],
  ...over,
});
function fakeApi(data: ToTestList | null = list()): ToTestApi & { answer: ReturnType<typeof vi.fn> } {
  return {
    list: vi.fn(async () => data),
    answer: vi.fn(async (id: string, device, answer, note = '') => ({ id, device, answer, note, points: answer === 'skip' ? 0 : 8, phase_done: false })),
    add: vi.fn(async () => true), edit: vi.fn(async () => true), retire: vi.fn(async () => true),
  } as unknown as ToTestApi & { answer: ReturnType<typeof vi.fn> };
}
const show = (api: ToTestApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

beforeEach(() => { who.signedIn = true; who.superAdmin = false; who.comments = false; window.localStorage.setItem('ifc.pilot.device', 'desktop'); });

describe('To test', () => {
  it('lists the phase’s items with the member’s answers and today’s points', async () => {
    show(fakeApi());
    expect(await screen.findByRole('heading', { name: 'Post on Home' })).toBeInTheDocument();
    expect(screen.getByText('1 of 2 done on a computer')).toBeInTheDocument();
    expect(screen.getByText('6 of 20 To test points today')).toBeInTheDocument();
    const post = screen.getByRole('group', { name: 'Your answer for “Post on Home”' });
    expect(within(post).getByRole('button', { name: 'It works' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Nobody has tested this on a computer yet: +2')).toBeInTheDocument();
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('To test');
  });

  it('saves an answer and says what it earned', async () => {
    const api = fakeApi();
    show(api);
    const rooms = await screen.findByRole('group', { name: 'Your answer for “Join a Room”' });
    await userEvent.click(within(rooms).getByRole('button', { name: 'It works' }));
    expect(api.answer).toHaveBeenCalledWith('desktop-rooms', 'desktop', 'works', '');
    expect(await screen.findByRole('status')).toHaveTextContent('Saved: it works. +8 Pilot points');
  });

  it('asks what went wrong before saving a problem, and links to Report a bug', async () => {
    const api = fakeApi();
    show(api);
    const rooms = await screen.findByRole('group', { name: 'Your answer for “Join a Room”' });
    await userEvent.click(within(rooms).getByRole('button', { name: 'Found a problem' }));
    expect(api.answer).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('What went wrong? (optional)'), 'Join did nothing');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(api.answer).toHaveBeenCalledWith('desktop-rooms', 'desktop', 'problem', 'Join did nothing');
    expect(screen.getByRole('link', { name: 'Report a bug' })).toHaveAttribute('href', '/report-bug');
  });

  it('answers per device: switching to a phone shows the phone’s answers', async () => {
    show(fakeApi());
    await screen.findByRole('heading', { name: 'Post on Home' });
    await userEvent.click(screen.getByRole('radio', { name: 'Phone' }));
    expect(screen.getByRole('radio', { name: 'Phone' })).toHaveAttribute('aria-checked', 'true');
    const post = screen.getByRole('group', { name: 'Your answer for “Post on Home”' });
    expect(within(post).getByRole('button', { name: 'It works' })).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('ifc.pilot.device')).toBe('mobile');
  });

  it('says so when an answer isn’t saved', async () => {
    const api = fakeApi();
    api.answer.mockResolvedValueOnce(null);
    show(api);
    const rooms = await screen.findByRole('group', { name: 'Your answer for “Join a Room”' });
    await userEvent.click(within(rooms).getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your answer wasn’t saved.');
  });

  it('before Pilot points are on: answers are kept, points start later', async () => {
    show(fakeApi(list({ points_on: false })));
    expect(await screen.findByText('Points start counting when the pilot begins. Your answers are saved now.')).toBeInTheDocument();
    expect(screen.queryByText(/Nobody has tested this/)).not.toBeInTheDocument();
  });

  it('a guest is asked to sign in', () => {
    who.signedIn = false;
    show(fakeApi());
    expect(screen.getByRole('heading', { name: 'Sign in to start testing' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  });

  it('the Super Admin adds and retires items', async () => {
    who.superAdmin = true;
    const api = fakeApi(list({ can_edit: true }));
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Add an item' }));
    await userEvent.type(screen.getByLabelText('Title'), 'Open Help');
    await userEvent.type(screen.getByLabelText('Start page (optional, like /settings)'), '/help');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.add).toHaveBeenCalledWith('desktop', { title: 'Open Help', steps: '', link: '/help' });
    await userEvent.click(screen.getAllByRole('button', { name: 'Retire' })[0]!);
    expect(api.retire).toHaveBeenCalledWith('desktop-post', true);
  });

  it('every answer button is at least 44px tall', async () => {
    show(fakeApi());
    const rooms = await screen.findByRole('group', { name: 'Your answer for “Join a Room”' });
    for (const b of within(rooms).getAllByRole('button')) expect(b.className).toMatch(/min-h-11/);
  });

  it('a phase that hasn’t started shows its list but no answer buttons, and says when it opens', async () => {
    const api = fakeApi(list({ phase: { id: 'mobile', device: 'mobile', starts_on: '2099-02-01', ends_on: '2099-03-14', now: false } }));
    show(api);
    expect(await screen.findByText('Post on Home')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'It works' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/^Answers open on /).length).toBe(2);
    expect(screen.getByText(/This phase opens on /)).toBeInTheDocument();
  });

  it('each item links to its comments only while the comments switch is on', async () => {
    show(fakeApi());
    expect(await screen.findByText('Post on Home')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Comments' })).not.toBeInTheDocument();
    who.comments = true;
    document.body.innerHTML = '';
    show(fakeApi());
    expect(await screen.findByText('Post on Home')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Comments' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/beta-hq/to-test/desktop-post', '/beta-hq/to-test/desktop-rooms']);
  });

  it('guesses the device from the screen when none was chosen', () => {
    window.localStorage.removeItem('ifc.pilot.device');
    expect(startingDevice(390)).toBe('mobile');
    expect(startingDevice(800)).toBe('tablet');
    expect(startingDevice(1280)).toBe('desktop');
  });
});
